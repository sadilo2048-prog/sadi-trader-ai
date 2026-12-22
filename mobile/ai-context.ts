import type { MarketWatchNormalizedRow } from "./marketwatch";
import type { WatchlistInsight } from "./watchlist-insights";

export type AiContextFreshness = "fresh" | "stale" | "unknown";

export type AiMarketContext = {
  generatedAt: string;
  sourceTimestamp: string | null;
  freshness: AiContextFreshness;
  matchedWatchlistCount: number;
  missingWatchlistCount: number;
  ambiguousWatchlistCount: number;
  descriptiveSummaryAllowed: boolean;
  tradeSignalsAllowed: false;
  limitations: string[];
  instruments: Array<{
    symbol: string;
    description: string;
    last: number | null;
    close: number | null;
    yesterday: number | null;
    changePct: number | null;
    volume: number | null;
    turnover: number | null;
    tradeCount: number | null;
    instrumentCode: string | null;
    instrumentId: string | null;
    companyIsin: string | null;
    sourceTimestampCandidate: string | null;
    sourceTimestampStatus: "candidate_unverified" | "not_provided" | "invalid";
    orderBookCandidateKeys: string[];
  }>;
};

export function buildAiMarketContext(
  insights: WatchlistInsight[],
  options: {
    generatedAt?: string;
    sourceTimestamp?: string | null;
    nowMs?: number;
    maxAgeSeconds?: number;
  } = {},
): AiMarketContext {
  const generatedAt = options.generatedAt ?? new Date(options.nowMs ?? Date.now()).toISOString();
  const nowMs = options.nowMs ?? Date.parse(generatedAt);
  const sourceTimestamp = options.sourceTimestamp ?? null;
  const sourceMs = sourceTimestamp ? Date.parse(sourceTimestamp) : Number.NaN;
  const maxAgeMs = (options.maxAgeSeconds ?? 300) * 1000;
  const ageMs = nowMs - sourceMs;
  const freshness: AiContextFreshness = !Number.isFinite(sourceMs)
    ? "unknown"
    : ageMs < 0 || ageMs > maxAgeMs
      ? "stale"
      : "fresh";

  const matched = insights.filter(
    (item): item is WatchlistInsight & { row: MarketWatchNormalizedRow } =>
      item.status === "matched" && item.row !== null,
  );

  const limitations: string[] = [];
  if (freshness === "unknown") limitations.push("زمان معتبر منبع بازار در دسترس نیست؛ زمان دریافت گوشی جایگزین آن نیست.");
  if (freshness === "stale") limitations.push("timestamp منبع قدیمی یا نامعتبر است؛ از این snapshot برای نتیجه‌گیری جاری استفاده نکنید.");
  if (insights.some((item) => item.status === "ambiguous")) limitations.push("برخی نمادها تطبیق مبهم دارند و از زمینه تحلیل حذف شده‌اند.");
  if (insights.some((item) => item.status === "missing")) limitations.push("برخی نمادها در snapshot فعلی وجود ندارند.");
  limitations.push("این زمینه فقط برای خلاصه توصیفی است؛ تولید سیگنال یا توصیه معامله غیرفعال است.");
  limitations.push("شناسه ابزار و کیفیت تاریخچه قیمت هنوز باید مستقل اعتبارسنجی شوند.");
  if (matched.some(({ row }) => row.sourceTimestampStatus === "candidate_unverified")) {
    limitations.push("زمان dEven/hEven فقط candidate_unverified است؛ تا اعتبارسنجی مستندات و نمونه‌های زنده، تازگی قطعی محسوب نمی‌شود.");
  }
  if (matched.some(({ row }) => row.orderBookCandidateKeys.length > 0)) {
    limitations.push("کلیدهای احتمالی دفتر سفارش فقط شناسایی شده‌اند؛ ساختار، سمت سفارش و واحدهای آن‌ها هنوز تأیید نشده است.");
  }

  return {
    generatedAt,
    sourceTimestamp,
    freshness,
    matchedWatchlistCount: matched.length,
    missingWatchlistCount: insights.filter((item) => item.status === "missing").length,
    ambiguousWatchlistCount: insights.filter((item) => item.status === "ambiguous").length,
    descriptiveSummaryAllowed: matched.length > 0,
    tradeSignalsAllowed: false,
    limitations,
    instruments: matched.map(({ symbol, row, changePct }) => ({
      symbol,
      description: row.description,
      last: row.last,
      close: row.close,
      yesterday: row.yesterday,
      changePct,
      volume: row.volume,
      turnover: row.turnover,
      tradeCount: row.tradeCount,
      instrumentCode: row.instrumentCode,
      instrumentId: row.isin,
      companyIsin: row.companyIsin,
      sourceTimestampCandidate: row.sourceTimestampCandidate,
      sourceTimestampStatus: row.sourceTimestampStatus,
      orderBookCandidateKeys: row.orderBookCandidateKeys,
    })),
  };
}
