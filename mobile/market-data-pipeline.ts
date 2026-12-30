import { normalizeMarketWatchRows, type MarketWatchNormalizedRow } from "./marketwatch";

export const TSETMC_MARKETWATCH_ENDPOINT =
  "https://cdn.tsetmc.com/api/ClosingPrice/GetMarketWatch?market=0&industrialGroup=&paperTypes%5B0%5D=1&paperTypes%5B1%5D=2&paperTypes%5B2%5D=3&paperTypes%5B3%5D=4&paperTypes%5B4%5D=5&paperTypes%5B5%5D=6&paperTypes%5B6%5D=7&paperTypes%5B7%5D=8&paperTypes%5B8%5D=9&showTraded=false&withBestLimits=false&hEven=0&RefID=0";

export type MarketSnapshotStatus = "ready" | "partial" | "unavailable";

export type MarketSnapshot = {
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
  };
  rows: MarketWatchNormalizedRow[];
  tradeSignalsAllowed: false;
  deliveryStatus: "live" | "cached" | "unavailable";
  cacheAgeSeconds: number | null;
  lastSuccessfulReceivedAt: string | null;
  error: string | null;
  qualityNotes: string[];
};

export type MarketSnapshotOptions = {
  fetcher?: (input: string, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  now?: () => Date;
  cacheStore?: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
};

const SNAPSHOT_CACHE_KEY = "sadi-trader-ai.tsetmc.marketwatch.last-success.v1";
const TRANSIENT_HTTP_STATUSES = new Set([408, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [700, 1600];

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
    timestampEvidence: { candidateUnverified: 0, invalid: 0, missing: 0, verified: 0 },
    rows: [],
    tradeSignalsAllowed: false,
    deliveryStatus: "unavailable",
    cacheAgeSeconds: null,
    lastSuccessfulReceivedAt: null,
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
export async function fetchMarketSnapshot(options: MarketSnapshotOptions = {}): Promise<MarketSnapshot> {
  const now = options.now ?? (() => new Date());
  const startedAt = now();
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 45_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let receivedHttpStatus: number | null = null;

  const useCachedSnapshot = async (failure: MarketSnapshot): Promise<MarketSnapshot> => {
    if (!options.cacheStore) return failure;
    try {
      const raw = await options.cacheStore.getItem(SNAPSHOT_CACHE_KEY);
      if (!raw) return failure;
      const cached = JSON.parse(raw) as MarketSnapshot;
      const cachedAt = Date.parse(cached?.receivedAt ?? "");
      if (!Array.isArray(cached?.rows) || cached.rows.length === 0 || !Number.isFinite(cachedAt)) return failure;
      const ageSeconds = Math.max(0, Math.floor((now().getTime() - cachedAt) / 1000));
      return { ...cached, status: "partial", deliveryStatus: "cached", cacheAgeSeconds: ageSeconds,
        lastSuccessfulReceivedAt: cached.receivedAt, requestStartedAt: failure.requestStartedAt,
        receivedAt: failure.receivedAt, durationMs: failure.durationMs, httpStatus: failure.httpStatus,
        error: failure.error, tradeSignalsAllowed: false,
        qualityNotes: [...cached.qualityNotes, "دریافت زنده ناموفق بود (" + (failure.error ?? "خطای نامشخص") + "). داده زیر از کش محلی بازیابی شده و زنده نیست.",
          "آخرین دریافت موفق: " + cached.receivedAt + "؛ سن کش: " + ageSeconds + " ثانیه.",
          "داده کش‌شده فقط برای مشاهده/مقایسه است؛ آمادگی معامله و سیگنال معاملاتی از آن صادر نمی‌شود."] };
    } catch { return failure; }
  };

  const fail = async (receivedAt: Date, message: string, status: number | null): Promise<MarketSnapshot> => {
    const failure = emptySnapshot(startedAt, receivedAt, Math.max(0, receivedAt.getTime() - startedAt.getTime()), message, status);
    return useCachedSnapshot(failure);
  };

  try {
    let response: Response | null = null;
    let lastError = "خطای نامشخص شبکه.";
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        response = await (options.fetcher ?? fetch)(TSETMC_MARKETWATCH_ENDPOINT, {
          method: "GET", headers: { Accept: "application/json, text/plain, */*", "Cache-Control": "no-cache",
            Pragma: "no-cache", "User-Agent": "SADI-TRADER-AI/0.7.3", Referer: "https://www.tsetmc.com/" },
          signal: controller.signal,
        });
        receivedHttpStatus = response.status;
        if (response.ok || !TRANSIENT_HTTP_STATUSES.has(response.status) || attempt === RETRY_DELAYS_MS.length) break;
        lastError = "HTTP " + response.status;
      } catch (error) {
        lastError = error instanceof Error && error.name === "AbortError" ? "مهلت دریافت MarketWatch تمام شد." : error instanceof Error ? error.message : "خطای نامشخص شبکه.";
        if (attempt === RETRY_DELAYS_MS.length || controller.signal.aborted) { response = null; break; }
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }

    const receivedAt = now();
    const durationMs = Math.max(0, receivedAt.getTime() - startedAt.getTime());
    if (!response) return fail(receivedAt, lastError, receivedHttpStatus);
    if (!response.ok) return fail(receivedAt, "HTTP " + response.status + " پس از تلاش مجدد کنترل‌شده", response.status);
    const body = await response.text();
    if (!body.trim()) return fail(receivedAt, "پاسخ منبع خالی است.", response.status);
    let payload: unknown;
    try { payload = JSON.parse(body); } catch { return fail(receivedAt, "پاسخ منبع JSON معتبر نیست.", response.status); }
    const rawRows = extractRows(payload);
    if (!rawRows.length) return fail(receivedAt, "ساختار ردیف‌های MarketWatch در پاسخ پیدا نشد.", response.status);
    const deduplicated = deduplicateExactRows(rawRows);
    const rows = normalizeMarketWatchRows(deduplicated.rows);
    const namedRows = rows.filter((row) => row.symbol.length > 0);
    const groups = new Map<string, number>();
    namedRows.forEach((row) => groups.set(row.normalizedSymbol, (groups.get(row.normalizedSymbol) ?? 0) + 1));
    const ambiguousSymbolGroups = [...groups.values()].filter((count) => count > 1).length;
    const timestampEvidence = { candidateUnverified: rows.filter((row) => row.sourceTimestampStatus === "candidate_unverified").length,
      invalid: rows.filter((row) => row.sourceTimestampStatus === "invalid").length,
      missing: rows.filter((row) => row.sourceTimestampStatus === "not_provided").length, verified: 0 as const };
    const status: MarketSnapshotStatus = namedRows.length ? (ambiguousSymbolGroups > 0 || namedRows.length < Math.max(1, Math.ceil(deduplicated.rows.length * 0.8)) ? "partial" : "ready") : "partial";
    const snapshot: MarketSnapshot = { status, source: "TSETMC public CDN", endpoint: TSETMC_MARKETWATCH_ENDPOINT,
      requestStartedAt: startedAt.toISOString(), receivedAt: receivedAt.toISOString(), durationMs, httpStatus: response.status,
      recordCount: rawRows.length, symbolCount: namedRows.length, exactDuplicateRowsRemoved: deduplicated.removed,
      ambiguousSymbolGroups, timestampEvidence, rows, tradeSignalsAllowed: false, deliveryStatus: "live",
      cacheAgeSeconds: 0, lastSuccessfulReceivedAt: receivedAt.toISOString(),
      error: namedRows.length ? null : "پاسخ دریافت شد اما نماد قابل‌خواندن نداشت.",
      qualityNotes: ["دریافت مستقیم روی گوشی انجام شده است؛ این مسیر به API Key یا سرور اختصاصی برنامه نیاز ندارد.",
        "زمان دریافت گوشی با زمان ثبت‌شده در منبع تفاوت دارد و جایگزین آن نیست.",
        "زمان نامزدِ تأییدنشده: " + timestampEvidence.candidateUnverified + "؛ زمان نامعتبر: " + timestampEvidence.invalid + "؛ زمان مفقود: " + timestampEvidence.missing + ".",
        "هیچ timestamp منبع در این مرحله به‌طور مستقل تأیید نشده است؛ تازگی بازار نامشخص می‌ماند.",
        "ردیف تکراری کاملاً یکسان حذف‌شده: " + deduplicated.removed + "؛ گروه نمادهای چندردیفی/مبهم: " + ambiguousSymbolGroups + ".",
        "پردازش و نرمال‌سازی در حافظه گوشی انجام می‌شود؛ هیچ payload به سرور SADI ارسال نمی‌شود.",
        "این endpoint عمومی و مستندنشده است؛ ممکن است محدود، مسدود یا تغییر کند."] };
    if (options.cacheStore && namedRows.length > 0) { try { await options.cacheStore.setItem(SNAPSHOT_CACHE_KEY, JSON.stringify(snapshot)); } catch { /* best-effort cache */ } }
    return snapshot;
  } catch (error) {
    const receivedAt = now();
    const message = error instanceof Error && error.name === "AbortError" ? "مهلت دریافت MarketWatch تمام شد." : error instanceof Error ? error.message : "خطای نامشخص شبکه.";
    return fail(receivedAt, message, receivedHttpStatus);
  } finally { clearTimeout(timer); }
}
