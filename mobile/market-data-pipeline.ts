import { normalizeMarketWatchRows, type MarketWatchNormalizedRow } from "./marketwatch";
import { enrichMarketWatchTimestamps } from "./tsetmc-marketwatch-enrichment";

export const TSETMC_MARKETWATCH_ENDPOINT =
  "https://cdn.tsetmc.com/api/ClosingPrice/GetMarketWatch?market=0&industrialGroup=&paperTypes%5B0%5D=1&paperTypes%5B1%5D=2&paperTypes%5B2%5D=3&paperTypes%5B3%5D=4&paperTypes%5B4%5D=5&paperTypes%5B5%5D=6&paperTypes%5B6%5D=7&paperTypes%5B7%5D=8&paperTypes%5B8%5D=9&showTraded=false&withBestLimits=false&hEven=0&RefID=0";

export const TSETMC_DAILY_ALL_ENDPOINT = "https://cdn.tsetmc.com/api/ClosingPrice/GetClosingPriceDailyAllInst";
export const TSETMC_MARKET_OVERVIEW_ENDPOINT = "https://cdn.tsetmc.com/api/MarketData/GetMarketOverview/0";

export type MarketSnapshotStatus = "ready" | "partial" | "unavailable";

export type MarketOverviewEvidence = {\n  status: "reachable" | "unavailable" | "schema_unrecognized";\n  indexLastValue: number | null;\n  indexChange: number | null;\n  equalWeightIndexLastValue: number | null;\n  equalWeightIndexChange: number | null;\n  marketValue: number | null;\n  marketState: string | null;\n  sourceTimestamp: null;\n  freshness: "unknown";\n};\n\nexport type MarketSnapshot = {\n  marketOverview: MarketOverviewEvidence;
  status: MarketSnapshotStatus;
  source: "TSETMC public CDN";
  endpoint: string;
  requestStartedAt: string;
  receivedAt: string;
  durationMs: number;
  httpStatus: number | null;
  recordCount: number;
  symbolCount: number;
  exactDuplicateRowsRemoved: number;
  ambiguousSymbolGroups: number;
  timestampEvidence: {
    candidateUnverified: number;
    invalid: number;
    missing: number;
    verified: 0;
    dailyAllMatched: number;
    dailyAllFallbackApplied: number;
    dailyAllPriceMismatch: number;
    dailyAllAmbiguousIds: number;
    dailyAllUnavailable: boolean;
  };
  rows: MarketWatchNormalizedRow[];
  tradeSignalsAllowed: false;
  error: string | null;
  qualityNotes: string[];
};

export type MarketSnapshotOptions = {
  fetcher?: (input: string, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  now?: () => Date;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractRows(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (!isRecord(payload)) return [];

  const preferredKeys = [
    "marketWatch", "marketwatch", "marketWatchData", "closingPrice",
    "data", "result", "rows", "items",
  ];
  for (const key of preferredKeys) {
    const value = payload[key];
    if (Array.isArray(value)) return value.filter(isRecord);
  }
  const firstArray = Object.values(payload).find(Array.isArray);
  if (Array.isArray(firstArray)) return firstArray.filter(isRecord);
  return [];
}

function toNumber(value: unknown): number | null {\n  if (value === null || value === undefined || value === "") return null;\n  const parsed = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());\n  return Number.isFinite(parsed) ? parsed : null;\n}\n\nfunction extractMarketOverview(payload: unknown): MarketOverviewEvidence {\n  if (!isRecord(payload)) return { status: "schema_unrecognized", indexLastValue: null, indexChange: null, equalWeightIndexLastValue: null, equalWeightIndexChange: null, marketValue: null, marketState: null, sourceTimestamp: null, freshness: "unknown" };\n  const raw = payload.marketOverview ?? payload.marketoverview ?? payload.data ?? payload;\n  const row = Array.isArray(raw) ? (isRecord(raw[0]) ? raw[0] : null) : isRecord(raw) ? raw : null;\n  if (!row) return { status: "schema_unrecognized", indexLastValue: null, indexChange: null, equalWeightIndexLastValue: null, equalWeightIndexChange: null, marketValue: null, marketState: null, sourceTimestamp: null, freshness: "unknown" };\n  const result = {\n    status: "reachable" as const,\n    indexLastValue: toNumber(row.indexLastValue ?? row.indexLast),\n    indexChange: toNumber(row.indexChange ?? row.indexChangeValue),\n    equalWeightIndexLastValue: toNumber(row.indexEqualWeightedLastValue ?? row.equalWeightIndexLastValue),\n    equalWeightIndexChange: toNumber(row.indexEqualWeightedChange ?? row.equalWeightIndexChange),\n    marketValue: toNumber(row.marketValue ?? row.marketValueTotal),\n    marketState: row.marketState === null || row.marketState === undefined ? null : String(row.marketState),\n    sourceTimestamp: null,\n    freshness: "unknown" as const,\n  };\n  const hasEvidence = result.indexLastValue !== null || result.indexChange !== null || result.equalWeightIndexLastValue !== null || result.marketValue !== null || result.marketState !== null;\n  return hasEvidence ? result : { ...result, status: "schema_unrecognized" };\n}\n\nfunction extractDailyAllRows(payload: unknown): Record<string, unknown>[] {
  if (!isRecord(payload)) return [];
  const value = payload.closingPriceDailyAllInst ?? payload.closingPriceDailyAllInstDto ?? payload.data;
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function deduplicateExactRows(rows: Record<string, unknown>[]): {
  rows: Record<string, unknown>[];
  removed: number;
} {
  const seen = new Set<string>();
  const unique: Record<string, unknown>[] = [];
  rows.forEach((row) => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return;
    seen.add(key);
    unique.push(row);
  });
  return { rows: unique, removed: rows.length - unique.length };
}

function emptySnapshot(
  startedAt: Date,
  receivedAt: Date,
  durationMs: number,
  error: string,
  httpStatus: number | null = null,
): MarketSnapshot {
  return {
    status: "unavailable",
    source: "TSETMC public CDN",
    endpoint: TSETMC_MARKETWATCH_ENDPOINT,
    requestStartedAt: startedAt.toISOString(),
    receivedAt: receivedAt.toISOString(),
    durationMs,
    httpStatus,
    recordCount: 0,
    symbolCount: 0,
    exactDuplicateRowsRemoved: 0,
    ambiguousSymbolGroups: 0,
    marketOverview: { status: "unavailable", indexLastValue: null, indexChange: null, equalWeightIndexLastValue: null, equalWeightIndexChange: null, marketValue: null, marketState: null, sourceTimestamp: null, freshness: "unknown" },\n    timestampEvidence: { candidateUnverified: 0, invalid: 0, missing: 0, verified: 0, dailyAllMatched: 0, dailyAllFallbackApplied: 0, dailyAllPriceMismatch: 0, dailyAllAmbiguousIds: 0, dailyAllUnavailable: true },
    rows: [],
    tradeSignalsAllowed: false,
    error,
    qualityNotes: [
      "دریافت ناموفق است؛ داده قبلی نباید به‌جای snapshot تازه نمایش داده شود.",
      "هیچ سیگنال معاملاتی یا سفارشی از این پاسخ ساخته نمی‌شود.",
    ],
  };
}

/**
 * Fetches the public TSETMC MarketWatch endpoint directly from the Android app.
 * No API key, application server, or remote processing service is involved.
 */
export async function fetchMarketSnapshot(
  options: MarketSnapshotOptions = {},
): Promise<MarketSnapshot> {
  const now = options.now ?? (() => new Date());
  const startedAt = now();
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 45_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let receivedHttpStatus: number | null = null;
  try {
    const response = await (options.fetcher ?? fetch)(TSETMC_MARKETWATCH_ENDPOINT, {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        "User-Agent": "SADI-TRADER-AI/0.7.2",
        Referer: "https://www.tsetmc.com/",
      },
      signal: controller.signal,
    });
    receivedHttpStatus = response.status;
    const receivedAt = now();
    const durationMs = Math.max(0, receivedAt.getTime() - startedAt.getTime());
    if (!response.ok) {
      return emptySnapshot(startedAt, receivedAt, durationMs, `HTTP ${response.status}`, response.status);
    }

    const body = await response.text();
    if (!body.trim()) {
      return emptySnapshot(startedAt, receivedAt, durationMs, "پاسخ منبع خالی است.", response.status);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return emptySnapshot(startedAt, receivedAt, durationMs, "پاسخ منبع JSON معتبر نیست.", response.status);
    }

    const rawRows = extractRows(payload);
    if (!rawRows.length) {
      return emptySnapshot(startedAt, receivedAt, durationMs, "ساختار ردیف‌های MarketWatch در پاسخ پیدا نشد.", response.status);
    }

    // Fetch market-wide overview separately from per-instrument MarketWatch.\n    let marketOverview: MarketOverviewEvidence = { status: "unavailable", indexLastValue: null, indexChange: null, equalWeightIndexLastValue: null, equalWeightIndexChange: null, marketValue: null, marketState: null, sourceTimestamp: null, freshness: "unknown" };\n    try {\n      const overviewResponse = await (options.fetcher ?? fetch)(TSETMC_MARKET_OVERVIEW_ENDPOINT, {\n        method: "GET", headers: { Accept: "application/json, text/plain, */*", "Cache-Control": "no-cache", Pragma: "no-cache", "User-Agent": "SADI-TRADER-AI/0.8.1", Referer: "https://www.tsetmc.com/" }, signal: controller.signal,\n      });\n      if (overviewResponse.ok) {\n        const overviewBody = await overviewResponse.text();\n        if (overviewBody.trim()) { try { marketOverview = extractMarketOverview(JSON.parse(overviewBody)); } catch { marketOverview = { ...marketOverview, status: "schema_unrecognized" }; } }\n      }\n    } catch { /* overview is supplemental; retain its unavailable state */ }\n\n    // Cross-check missing MarketWatch event dates against TSETMC all-instrument daily closes.
    // Fallback requires the same insCode and an identical positive closing price.
    let dailyAllRows: Record<string, unknown>[] = [];
    let dailyAllUnavailable = false;
    try {
      const dailyResponse = await (options.fetcher ?? fetch)(TSETMC_DAILY_ALL_ENDPOINT, {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain, */*",
          "Cache-Control": "no-cache",
          Pragma: "no-cache",
          "User-Agent": "SADI-TRADER-AI/0.8.1",
          Referer: "https://www.tsetmc.com/",
        },
        signal: controller.signal,
      });
      if (!dailyResponse.ok) dailyAllUnavailable = true;
      else {
        const dailyBody = await dailyResponse.text();
        if (!dailyBody.trim()) dailyAllUnavailable = true;
        else {
          try { dailyAllRows = extractDailyAllRows(JSON.parse(dailyBody)); }
          catch { dailyAllUnavailable = true; }
          if (!dailyAllRows.length) dailyAllUnavailable = true;
        }
      }
    } catch { dailyAllUnavailable = true; }

    const deduplicated = deduplicateExactRows(rawRows);
    const enrichment = enrichMarketWatchTimestamps(deduplicated.rows, dailyAllRows);
    const rows = normalizeMarketWatchRows(enrichment.rows);
    const namedRows = rows.filter((row) => row.symbol.length > 0);
    const groups = new Map<string, number>();
    namedRows.forEach((row) => groups.set(row.normalizedSymbol, (groups.get(row.normalizedSymbol) ?? 0) + 1));
    const ambiguousSymbolGroups = [...groups.values()].filter((count) => count > 1).length;
    const timestampEvidence = {
      candidateUnverified: rows.filter((row) => row.sourceTimestampStatus === "candidate_unverified").length,
      invalid: rows.filter((row) => row.sourceTimestampStatus === "invalid").length,
      missing: rows.filter((row) => row.sourceTimestampStatus === "not_provided").length,
      verified: 0 as const,
      dailyAllMatched: enrichment.stats.matchedInstruments,
      dailyAllFallbackApplied: enrichment.stats.fallbackApplied,
      dailyAllPriceMismatch: enrichment.stats.priceMismatch,
      dailyAllAmbiguousIds: enrichment.stats.ambiguousDailyIds,
      dailyAllUnavailable,
    };
    const timeOnlyRows = rows.filter((row) => row.sourceEventDate === null && row.sourceEventTime !== null).length;
    const status: MarketSnapshotStatus = namedRows.length
      ? ambiguousSymbolGroups > 0 || namedRows.length < Math.max(1, Math.ceil(deduplicated.rows.length * 0.8))
        ? "partial"
        : "ready"
      : "partial";

    return {
      status,
      source: "TSETMC public CDN",
      endpoint: TSETMC_MARKETWATCH_ENDPOINT,
      requestStartedAt: startedAt.toISOString(),
      receivedAt: receivedAt.toISOString(),
      durationMs,
      httpStatus: response.status,
      recordCount: rawRows.length,
      symbolCount: namedRows.length,
      exactDuplicateRowsRemoved: deduplicated.removed,
      ambiguousSymbolGroups,
      timestampEvidence,
      rows,
      tradeSignalsAllowed: false,
      error: namedRows.length ? null : "پاسخ دریافت شد اما نماد قابل‌خواندن نداشت.",
      qualityNotes: [
        "دریافت مستقیم روی گوشی انجام شده است؛ این مسیر به API Key یا سرور اختصاصی برنامه نیاز ندارد.",
        "زمان دریافت گوشی با زمان ثبت‌شده در منبع تفاوت دارد و جایگزین آن نیست.",\n        `نمای کلی بازار TSETMC: ${marketOverview.status}؛ شاخص کل ${marketOverview.indexLastValue ?? "ناموجود"}؛ تغییر شاخص ${marketOverview.indexChange ?? "ناموجود"}؛ شاخص هم‌وزن ${marketOverview.equalWeightIndexLastValue ?? "ناموجود"}؛ ارزش بازار ${marketOverview.marketValue ?? "ناموجود"}.`,\n        "برای نمای کلی بازار timestamp مستقل دریافت نشده است؛ تازگی آن نامشخص است.",
        `زمان نامزدِ تأییدنشده: ${timestampEvidence.candidateUnverified}؛ زمان نامعتبر: ${timestampEvidence.invalid}؛ زمان مفقود: ${timestampEvidence.missing}.`,
        `برای ${timeOnlyRows} ردیف فقط ساعت رویداد دیده شد و تاریخ منبع صفر/ناموجود بود؛ این ساعت به timestamp کامل تبدیل نمی‌شود.`,
        `کنترل متقاطع endpoint روزانه TSETMC: ${timestampEvidence.dailyAllMatched} ابزار همسان؛ ${timestampEvidence.dailyAllFallbackApplied} زمان با تطبیق کد ابزار و قیمت پایانی بازیابی شد؛ ${timestampEvidence.dailyAllPriceMismatch} مورد اختلاف قیمت؛ ${timestampEvidence.dailyAllAmbiguousIds} کد تکراری در منبع روزانه.`,
        timestampEvidence.dailyAllUnavailable ? "endpoint روزانه همه ابزارها در دسترس نبود؛ زمان جایگزین اعمال نشد." : "endpoint روزانه همه ابزارها دریافت شد؛ زمان‌های بازیابی‌شده همچنان candidate_unverified هستند، نه زمان زنده تأییدشده.",
        "هیچ timestamp منبع در این مرحله به‌طور مستقل تأیید نشده است؛ تازگی بازار نامشخص می‌ماند.",
        `ردیف تکراری کاملاً یکسان حذف‌شده: ${deduplicated.removed}؛ گروه نمادهای چندردیفی/مبهم: ${ambiguousSymbolGroups}.`,
        "پردازش و نرمال‌سازی در حافظه گوشی انجام می‌شود؛ هیچ payload به سرور SADI ارسال نمی‌شود.",
        "این endpoint عمومی و مستندنشده است؛ ممکن است محدود، مسدود یا تغییر کند.",
      ],
    };
  } catch (error) {
    const receivedAt = now();
    const message = error instanceof Error && error.name === "AbortError"
      ? "مهلت دریافت MarketWatch تمام شد."
      : error instanceof Error ? error.message : "خطای نامشخص شبکه.";
    return emptySnapshot(
      startedAt,
      receivedAt,
      Math.max(0, receivedAt.getTime() - startedAt.getTime()),
      message,
      receivedHttpStatus,
    );
  } finally {
    clearTimeout(timer);
  }
}
