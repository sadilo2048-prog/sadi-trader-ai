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
 * Uses TSETMC's all-instrument daily-close endpoint only as a cross-check/fallback.
 * It never promotes a TSETMC timestamp to independently verified/live.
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

  let matchedInstruments = 0;
  let fallbackApplied = 0;
  let priceMismatch = 0;
  for (const code of duplicateCodes) byCode.delete(code);

  const rows = marketRows.map((marketRow) => {
    const code = codeOf(marketRow);
    const daily = code ? byCode.get(code) : undefined;
    if (!daily) return marketRow;
    matchedInstruments += 1;

    // Existing valid MarketWatch event time remains authoritative within that response.
    if (validTimestamp(marketRow)) return marketRow;

    // Require the same instrument ID and identical positive closing price before
    // borrowing the date/time fields from the daily-all endpoint.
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
