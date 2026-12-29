import { codalClient, type CodalLetterDetail, type CodalSearchResult } from "./codal-client";
import { fetchMarketSnapshot, type MarketSnapshot } from "./market-data-pipeline";

export const TSETMC_MARKET_OVERVIEW_ENDPOINT =
  "https://cdn.tsetmc.com/api/MarketData/GetMarketOverview/0";

export type MarketOverviewSnapshot = {
  status: "reachable" | "schema_unrecognized" | "unavailable";
  endpoint: string;
  receivedAt: string;
  httpStatus: number | null;
  indexLastValue: number | null;
  indexChange: number | null;
  equalWeightIndexLastValue: number | null;
  equalWeightIndexChange: number | null;
  marketValue: number | null;
  marketState: string | null;
  sourceTimestampCandidate: string | null;
  freshness: "unknown";
  error: string | null;
};

export type CodalWatchlistEvidence = {
  symbol: string;
  status: CodalSearchResult["status"] | "skipped";
  total: number;
  letters: CodalSearchResult["letters"];
  details: CodalLetterDetail[];
  detailError: string | null;
  receivedAt: string | null;
  error: string | null;
};

export type MarketIntelligenceCollection = {
  market: MarketSnapshot;
  marketOverview: MarketOverviewSnapshot;
  codal: CodalWatchlistEvidence[];
  startedAt: string;
  completedAt: string;
  coverage: { requestedSymbols: number; scannedSymbols: number; skippedSymbols: number };
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function numberFrom(...values: unknown[]): number | null {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const parsed = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function sourceTimeFrom(row: Record<string, unknown>): string | null {
  const date = String(row.dEven ?? row.date ?? row.sourceDate ?? "").trim();
  const time = String(row.hEven ?? row.time ?? row.sourceTime ?? "").trim();
  if (!/^\d{8}$/.test(date)) return null;
  if (!/^\d{1,6}$/.test(time)) return null;
  return `${date}T${time.padStart(6, "0")}`;
}

function emptyOverview(status: MarketOverviewSnapshot["status"], receivedAt: string, error: string | null, httpStatus: number | null = null): MarketOverviewSnapshot {
  return {
    status,
    endpoint: TSETMC_MARKET_OVERVIEW_ENDPOINT,
    receivedAt,
    httpStatus,
    indexLastValue: null,
    indexChange: null,
    equalWeightIndexLastValue: null,
    equalWeightIndexChange: null,
    marketValue: null,
    marketState: null,
    sourceTimestampCandidate: null,
    freshness: "unknown",
    error,
  };
}

export async function fetchTsetmcMarketOverview(
  fetcher: FetchLike = fetch,
  now: () => Date = () => new Date(),
): Promise<MarketOverviewSnapshot> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  let httpStatus: number | null = null;
  try {
    const response = await fetcher(TSETMC_MARKET_OVERVIEW_ENDPOINT, {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        "User-Agent": "SADI-TRADER-AI/0.8.2",
        Referer: "https://www.tsetmc.com/",
      },
      signal: controller.signal,
    });
    httpStatus = response.status;
    const receivedAt = now().toISOString();
    if (!response.ok) return emptyOverview("unavailable", receivedAt, `HTTP ${response.status}`, response.status);
    const body = await response.text();
    if (!body.trim()) return emptyOverview("schema_unrecognized", receivedAt, "پاسخ MarketOverall خالی است.", response.status);
    let payload: unknown;
    try { payload = JSON.parse(body); } catch {
      return emptyOverview("schema_unrecognized", receivedAt, "پاسخ MarketOverall، JSON معتبر نیست.", response.status);
    }
    if (!isRecord(payload)) return emptyOverview("schema_unrecognized", receivedAt, "ساختار MarketOverall شناخته نشد.", response.status);
    const raw = payload.marketOverview ?? payload.marketoverview ?? payload.data ?? payload;
    const row = Array.isArray(raw) ? (isRecord(raw[0]) ? raw[0] : null) : isRecord(raw) ? raw : null;
    if (!row) return emptyOverview("schema_unrecognized", receivedAt, "رکورد MarketOverall در پاسخ پیدا نشد.", response.status);
    const result = {
      status: "reachable" as const,
      endpoint: TSETMC_MARKET_OVERVIEW_ENDPOINT,
      receivedAt,
      httpStatus: response.status,
      indexLastValue: numberFrom(row.indexLastValue, row.indexLast),
      indexChange: numberFrom(row.indexChange, row.indexChangeValue),
      equalWeightIndexLastValue: numberFrom(row.indexEqualWeightedLastValue, row.equalWeightIndexLastValue),
      equalWeightIndexChange: numberFrom(row.indexEqualWeightedChange, row.equalWeightIndexChange),
      marketValue: numberFrom(row.marketValue, row.marketValueTotal),
      marketState: row.marketState === null || row.marketState === undefined ? null : String(row.marketState),
      sourceTimestampCandidate: sourceTimeFrom(row),
      freshness: "unknown" as const,
      error: null,
    };
    const hasFields = result.indexLastValue !== null || result.indexChange !== null ||
      result.equalWeightIndexLastValue !== null || result.marketValue !== null || result.marketState !== null;
    return hasFields ? result : emptyOverview("schema_unrecognized", receivedAt, "ساختار پاسخ تغییر کرده یا فیلدهای شاخص موجود نیستند.", response.status);
  } catch (error) {
    const message = error instanceof Error && error.name === "AbortError" ? "مهلت دریافت MarketOverall تمام شد." : error instanceof Error ? error.message : "خطای نامشخص شبکه.";
    return emptyOverview("unavailable", now().toISOString(), message, httpStatus);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Queries Codal sequentially to respect public-service rate limits. The five latest
 * notice summaries are collected for every selected symbol; latest report details are
 * read only for the first six symbols to bound network time and the offline model context.
 */
export async function fetchCodalWatchlist(
  symbols: string[],
  search: (symbol: string) => Promise<CodalSearchResult> = async (symbol) =>
    codalClient.searchLetters({ symbol, page: 1 }),
  maxSymbols = 20,
  read: (tracingNo: number) => Promise<CodalLetterDetail | null> = async (tracingNo) => codalClient.readLetter(tracingNo),
  maxDetailSymbols = 6,
): Promise<CodalWatchlistEvidence[]> {
  const unique = [...new Map(symbols.map((symbol) => [symbol.normalize("NFKC").trim(), symbol.trim()]))
    .values()].filter(Boolean);
  const output: CodalWatchlistEvidence[] = [];
  let detailScans = 0;
  for (const symbol of unique.slice(0, maxSymbols)) {
    try {
      const result = await search(symbol);
      const letters = result.letters.slice(0, 5);
      const details: CodalLetterDetail[] = [];
      let detailError: string | null = null;
      if (letters[0] && detailScans < maxDetailSymbols) {
        detailScans += 1;
        try {
          const detail = await read(letters[0].tracingNo);
          if (detail) details.push(detail);
          else detailError = "جزئیات آخرین اطلاعیه دریافت نشد.";
        } catch (error) {
          detailError = error instanceof Error ? error.message : "خواندن جزئیات اطلاعیه ناموفق بود.";
        }
      } else if (letters[0]) {
        detailError = `جزئیات گزارش در این دور برای کنترل حجم پردازش فقط برای ${maxDetailSymbols} نماد اول دریافت می‌شود.`;
      }
      output.push({
        symbol,
        status: result.status,
        total: result.total,
        letters,
        details,
        detailError,
        receivedAt: result.receivedAt,
        error: result.error,
      });
    } catch (error) {
      output.push({
        symbol,
        status: "unavailable",
        total: 0,
        letters: [],
        details: [],
        detailError: null,
        receivedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : "خطای نامشخص کدال.",
      });
    }
  }
  for (const symbol of unique.slice(maxSymbols)) {
    output.push({
      symbol, status: "skipped", total: 0, letters: [], details: [], detailError: null, receivedAt: null,
      error: `برای حفظ محدودیت درخواست، نماد پس از سقف ${maxSymbols} بررسی نشد.`,
    });
  }
  return output;
}

export async function collectMarketIntelligence(
  symbols: string[],
): Promise<MarketIntelligenceCollection> {
  const startedAt = new Date().toISOString();
  const [market, marketOverview] = await Promise.all([
    fetchMarketSnapshot(),
    fetchTsetmcMarketOverview(),
  ]);
  const codal = await fetchCodalWatchlist(symbols);
  return {
    market,
    marketOverview,
    codal,
    startedAt,
    completedAt: new Date().toISOString(),
    coverage: {
      requestedSymbols: new Set(symbols.map((symbol) => symbol.trim()).filter(Boolean)).size,
      scannedSymbols: codal.filter((item) => item.status !== "skipped").length,
      skippedSymbols: codal.filter((item) => item.status === "skipped").length,
    },
  };
}
