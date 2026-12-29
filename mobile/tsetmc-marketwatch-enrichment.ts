import { normalizeMarketWatchRows } from "./marketwatch";

export type TimestampEnrichmentStats = {
  dailyRows: number;
  matchedInstruments: number;
  fallbackApplied: number;
  priceMismatch: number;
  ambiguousDailyIds: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function positiveNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function codeOf(row: Record<string, unknown>): string {
  return String(row.insCode ?? row.inscode ?? "").trim();
}

function validTimestamp(row: Record<string, unknown>): boolean {
  const normalized = normalizeMarketWatchRows([row])[0];
  return normalized?.sourceTimestampCandidate !== null &&
    normalized?.sourceTimestampStatus === "candidate_unverified";
}

/**
 * Cross-checks missing MarketWatch event dates against the all-instrument daily
 * close endpoint. The fallback requires a unique instrument code and an exact
 * positive closing-price match. It never marks a timestamp independently verified.
 */
export function enrichMarketWatchTimestamps(
  marketRows: Record<string, unknown>[],
  dailyRows: unknown[],
): { rows: Record<string, unknown>[]; stats: TimestampEnrichmentStats } {
  const byCode = new Map<string, Record<string, unknown>>();
  const duplicateCodes = new Set<string>();
  for (const raw of dailyRows) {
    if (!isRecord(raw)) continue;
    const code = codeOf(raw);
    if (!code) continue;
    if (byCode.has(code)) duplicateCodes.add(code);
    else byCode.set(code, raw);
  }
  for (const code of duplicateCodes) byCode.delete(code);

  let matchedInstruments = 0;
  let fallbackApplied = 0;
  let priceMismatch = 0;
  const rows = marketRows.map((marketRow) => {
    const code = codeOf(marketRow);
    const daily = code ? byCode.get(code) : undefined;
    if (!daily) return marketRow;
    matchedInstruments += 1;
    if (validTimestamp(marketRow)) return marketRow;

    const marketClose = positiveNumber(marketRow.pcl ?? marketRow.pClosing);
    const dailyClose = positiveNumber(daily.pClosing ?? daily.pcl);
    if (marketClose === null || dailyClose === null || marketClose !== dailyClose) {
      priceMismatch += 1;
      return marketRow;
    }
    if (!validTimestamp(daily)) return marketRow;
    fallbackApplied += 1;
    return { ...marketRow, dEven: daily.dEven, hEven: daily.hEven };
  });

  return {
    rows,
    stats: {
      dailyRows: dailyRows.length,
      matchedInstruments,
      fallbackApplied,
      priceMismatch,
      ambiguousDailyIds: duplicateCodes.size,
    },
  };
}
