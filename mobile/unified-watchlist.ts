import type { AssistantEvidence } from "./ai-assistant-prompt";
import type { MarketSnapshot } from "./market-data-pipeline";
import type { MarketWatchNormalizedRow } from "./marketwatch";
import type { OpportunityResearchItem } from "./opportunity-engine";
import { normalizeTickerSymbol } from "./marketwatch";
import { assessIranMarketSession } from "./market-session";
import {
  assessEvidenceFreshness,
  assessTradeReadiness,
  formatResearchAndReadiness,
} from "./evidence-quality-gates";

export type UnifiedOutputProfile = "full" | "compact" | "aggregate";
export const UNIFIED_AI_BATCH_SIZE = 3;

export function getUnifiedOutputProfile(symbolCount: number): UnifiedOutputProfile {
  if (symbolCount <= 3) return "full";
  if (symbolCount <= 10) return "compact";
  return "aggregate";
}

export function chunkUnifiedWatchlistItems<T>(items: T[], batchSize = UNIFIED_AI_BATCH_SIZE): T[][] {
  const safeBatchSize = Math.max(1, Math.trunc(batchSize) || 1);
  const batches: T[][] = [];
  for (let offset = 0; offset < items.length; offset += safeBatchSize) {
    batches.push(items.slice(offset, offset + safeBatchSize));
  }
  return batches;
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const normalized = value.trim().replace(/\s+/g, " ");
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

function getSharedLimitations(items: OpportunityResearchItem[]): string[] {
  const counts = new Map<string, number>();
  items.forEach((item) => uniqueStrings(item.limitations).forEach((value) => {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }));
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([value]) => value);
}

function getSymbolLimitations(item: OpportunityResearchItem, shared: string[]): string[] {
  const sharedSet = new Set(shared);
  return uniqueStrings(item.limitations).filter((value) => !sharedSet.has(value));
}

function findMatches(snapshot: MarketSnapshot, symbol: string): MarketWatchNormalizedRow[] {
  const key = normalizeTickerSymbol(symbol);
  return snapshot.rows.filter((row) =>
    (row.normalizedSymbol || normalizeTickerSymbol(row.symbol)) === key
  );
}

function findUniqueQuote(snapshot: MarketSnapshot, symbol: string): MarketWatchNormalizedRow | null {
  const matches = findMatches(snapshot, symbol);
  return matches.length === 1 ? matches[0] : null;
}

function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? "ناموجود"
    : value.toLocaleString("fa-IR");
}

function formatChange(close: number | null, yesterday: number | null): string {
  if (close === null || yesterday === null || yesterday <= 0) return "ناموجود";
  return (((close - yesterday) / yesterday) * 100).toLocaleString("fa-IR", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }) + "٪";
}

function compactQuote(row: MarketWatchNormalizedRow | null, profile: UnifiedOutputProfile) {
  if (!row) return null;
  if (profile === "full") {
    return {
      last: row.last, close: row.close, yesterday: row.yesterday,
      first: row.first, low: row.low, high: row.high,
      volume: row.volume, turnover: row.turnover, tradeCount: row.tradeCount,
      instrumentCode: row.instrumentCode, isin: row.isin,
      sourceTimestampCandidate: row.sourceTimestampCandidate,
      sourceTimestampStatus: row.sourceTimestampStatus,
    };
  }
  if (profile === "compact") {
    return {
      last: row.last, close: row.close, yesterday: row.yesterday,
      volume: row.volume, turnover: row.turnover, tradeCount: row.tradeCount,
      instrumentCode: row.instrumentCode,
      sourceTimestampCandidate: row.sourceTimestampCandidate,
      sourceTimestampStatus: row.sourceTimestampStatus,
    };
  }
  return {
    last: row.last, close: row.close, yesterday: row.yesterday,
    volume: row.volume, turnover: row.turnover, tradeCount: row.tradeCount,
    sourceTimestampStatus: row.sourceTimestampStatus,
  };
}

export function assessWatchlistSymbolQuality(
  row: MarketWatchNormalizedRow | null,
  matchesCount: number,
  nowMs = Date.now(),
) {
  const freshness = assessEvidenceFreshness(
    row?.sourceTimestampCandidate ?? null,
    nowMs,
    { confirmedOpen: false, confirmedClosed: false },
  );
  const readiness = assessTradeReadiness({
    freshness: freshness.state,
    coverage: {
      required: 6,
      available: row ? 1 : 0,
      missing: row ? 5 : 6,
      stale: 0,
      invalid: row?.sourceTimestampStatus === "invalid" ? 1 : 0,
      conflicting: matchesCount > 1 ? 1 : 0,
    },
    identityUnique: matchesCount === 1,
    conflictsResolved: matchesCount <= 1,
  });
  return { freshness, readiness };
}

export function buildUnifiedWatchlistEvidence(
  snapshot: MarketSnapshot,
  items: OpportunityResearchItem[],
  generatedAt = new Date().toISOString(),
  totalSymbolCount = items.length,
): AssistantEvidence {
  const profile = getUnifiedOutputProfile(totalSymbolCount);
  const sharedLimitations = getSharedLimitations(items);
  const generatedAtMs = Date.parse(generatedAt);
  const watchlistEvidence = items.map((item) => {
    const matches = findMatches(snapshot, item.symbol);
    const row = matches.length === 1 ? matches[0] : null;
    const quality = assessWatchlistSymbolQuality(row, matches.length, generatedAtMs);
    return {
      symbol: item.symbol,
      matchStatus: item.status,
      quote: compactQuote(row, profile),
      researchPriorityScore: item.researchPriorityScore,
      rank: item.rank,
      confidence: item.confidence,
      evidenceCoveragePct: item.evidenceCoveragePct,
      reasons: item.reasons.slice(0, profile === "full" ? item.reasons.length : profile === "compact" ? 2 : 1),
      limitations: getSymbolLimitations(item, sharedLimitations),
      tradeAssessment: item.tradeAssessment,
      evidenceFreshness: quality.freshness,
      researchAndReadiness: formatResearchAndReadiness(item.researchPriorityScore, quality.readiness),
    };
  });

  const limitations = uniqueStrings([
    ...snapshot.qualityNotes,
    ...sharedLimitations.map((value) => "محدودیت مشترک نمادها: " + value),
    ...items.flatMap((item) => getSymbolLimitations(item, sharedLimitations).map(
      (value) => "محدودیت اختصاصی " + item.symbol + ": " + value,
    )),
    "زمان دریافت روی گوشی، timestamp منبع نیست؛ تازگی قیمت نمادها تأیید نشده است.",
    "رتبه پژوهشی فقط اولویت بررسی نسبی است و احتمال سود یا توصیه خرید/فروش نیست.",
    "آمادگی بررسی جداگانه محاسبه می‌شود؛ بدون timestamp معتبر نماد و تأیید مستقل وضعیت جلسه، داده زنده اعلام نمی‌شود.",
    "اطلاعیه‌های کدال، اخبار، عوامل بنیادی، ارز، نرخ بهره و کالاها فقط در صورت وجود شواهد صریح در payload قابل ارزیابی‌اند.",
    "داده‌های فاقد هویت یکتا یا دارای چند تطبیق از قیمت‌گذاری و رتبه‌بندی معتبر حذف می‌شوند.",
    "هیچ سفارش کارگزاری ثبت، ویرایش یا لغو نمی‌شود.",
  ]);

  const marketDataStatus = snapshot.status === "unavailable" ? "unavailable" : "partial";
  return {
    generatedAt,
    marketDataStatus,
    sourceObservations: [{
      source: snapshot.source,
      receivedAt: snapshot.receivedAt,
      sourceTimestamp: null,
      identityVerified: false,
      status: snapshot.error ? snapshot.status + ": " + snapshot.error : snapshot.status,
    }],
    marketRegime: {
      session: assessIranMarketSession(new Date(snapshot.receivedAt)),
      status: "not_independently_verified",
    },
    marketFeatures: [{
      outputProfile: profile,
      totalWatchlistSymbols: totalSymbolCount,
      batchSymbolCount: items.length,
      snapshot: {
        status: snapshot.status,
        source: snapshot.source,
        endpoint: snapshot.endpoint,
        requestStartedAt: snapshot.requestStartedAt,
        receivedAt: snapshot.receivedAt,
        httpStatus: snapshot.httpStatus,
        recordCount: snapshot.recordCount,
        symbolCount: snapshot.symbolCount,
        timestampEvidence: snapshot.timestampEvidence,
        cachedOrFallback: snapshot.qualityNotes.some((note) => note.includes("ذخیره‌شده روی گوشی")),
      },
      sharedLimitations,
      watchlist: watchlistEvidence,
    }],
    buyAnalyses: [],
    positionReviews: [],
    codalReports: [],
    limitations,
  };
}

export function buildUnifiedWatchlistReport(
  snapshot: MarketSnapshot,
  items: OpportunityResearchItem[],
): string {
  const profile = getUnifiedOutputProfile(items.length);
  const sharedLimitations = getSharedLimitations(items);
  const rankedCount = items.filter((item) => item.researchPriorityScore !== null).length;
  const blockedCount = items.filter((item) => item.tradeAssessment.status === "blocked").length;
  const lines = [
    "SADI TRADER AI | خروجی مشترک پایش آنلاین + دستیار آفلاین",
    "زمان ساخت: " + new Date().toISOString(),
    "حالت گزارش: " + (profile === "full" ? "کامل" : profile === "compact" ? "فشرده" : "تجمیعی"),
    "وضعیت دریافت: " + snapshot.status + " · منبع: " + snapshot.source + " · HTTP: " + (snapshot.httpStatus ?? "نامشخص"),
    "دریافت روی گوشی: " + snapshot.receivedAt + " · ردیف‌ها: " + snapshot.recordCount + " · نمادهای نام‌دار: " + snapshot.symbolCount,
    "اعتبار زمانی منبع: تأییدنشده؛ زمان دریافت گوشی جای timestamp منبع را نمی‌گیرد.",
    "واچ‌لیست: " + items.length + " نماد · دارای اولویت پژوهشی: " + rankedCount + " · ارزیابی معامله مسدود: " + blockedCount,
    "",
  ];

  if (profile === "full") {
    items.forEach((item) => {
      const matches = findMatches(snapshot, item.symbol);
      const row = matches.length === 1 ? matches[0] : null;
      const quality = assessWatchlistSymbolQuality(row, matches.length);
      lines.push(item.symbol + " | " + (item.researchPriorityScore === null
        ? "امتیاز ناموجود"
        : "اولویت " + item.researchPriorityScore + "/100 · رتبه " + item.rank));
      lines.push("تطبیق: " + item.status + " · اطمینان: " + item.confidence + " · پوشش شواهد: " + item.evidenceCoveragePct + "%");
      lines.push("تازگی شواهد: " + quality.freshness.state + " · " + quality.freshness.reason);
      lines.push("آمادگی بررسی: " + quality.readiness.state + " · موانع: " + quality.readiness.blockers.join("؛ "));
      if (row) {
        lines.push("آخرین: " + formatNumber(row.last) + " · پایانی: " + formatNumber(row.close) + " · روز قبل: " + formatNumber(row.yesterday) + " · تغییر: " + formatChange(row.close, row.yesterday));
        lines.push("حجم: " + formatNumber(row.volume) + " · ارزش: " + formatNumber(row.turnover) + " · معاملات: " + formatNumber(row.tradeCount));
        lines.push("شناسه ابزار: " + (row.instrumentCode ?? "ناموجود") + " · زمان نامزد منبع: " + (row.sourceTimestampCandidate ?? "ناموجود") + " (" + row.sourceTimestampStatus + ")");
      } else {
        lines.push(matches.length > 1
          ? "قیمت نمایش داده نشد: چند ردیف هم‌نام وجود دارد."
          : "قیمت نمایش داده نشد: نماد در snapshot یکتا پیدا نشد.");
      }
      item.reasons.forEach((reason) => lines.push("دلیل: " + reason));
      getSymbolLimitations(item, sharedLimitations).forEach((limitation) => lines.push("محدودیت اختصاصی: " + limitation));
      lines.push("ارزیابی معامله: " + item.tradeAssessment.status + "؛ این گزارش سیگنال خرید/فروش نیست.", "");
    });
  } else {
    lines.push("نماد | اولویت/رتبه | تطبیق | آخرین/پایانی | حجم/ارزش/تعداد | آمادگی | پوشش");
    items.forEach((item) => {
      const matches = findMatches(snapshot, item.symbol);
      const row = matches.length === 1 ? matches[0] : null;
      const quality = assessWatchlistSymbolQuality(row, matches.length);
      const priority = item.researchPriorityScore === null
        ? "—"
        : formatNumber(item.researchPriorityScore) + "/100 #" + formatNumber(item.rank);
      const quote = row ? formatNumber(row.last) + "/" + formatNumber(row.close) : "ناموجود/ناموجود";
      const activity = row
        ? formatNumber(row.volume) + "/" + formatNumber(row.turnover) + "/" + formatNumber(row.tradeCount)
        : "—/—/—";
      lines.push(
        item.symbol + " | " + priority + " | " + item.status + " | " + quote +
        " | " + activity + " | " + quality.readiness.state + " | " + item.evidenceCoveragePct + "% · " + item.confidence,
      );
    });
    if (profile === "compact") {
      items.forEach((item) => {
        const uniqueLimitations = getSymbolLimitations(item, sharedLimitations);
        if (item.researchPriorityScore === null || uniqueLimitations.length > 0) {
          lines.push(item.symbol + " — " + item.reasons.slice(0, 1).join("؛ "));
          uniqueLimitations.forEach((value) => lines.push("  محدودیت اختصاصی: " + value));
        }
      });
    } else {
      const focus = items.filter((item) => item.researchPriorityScore !== null).slice(0, 5);
      if (focus.length) {
        lines.push("", "دلایل اولویت پنج نماد نخست:");
        focus.forEach((item) => lines.push(item.symbol + ": " + item.reasons.slice(0, 1).join("؛ ")));
      }
      items.forEach((item) => getSymbolLimitations(item, sharedLimitations).forEach((value) => {
        lines.push("مورد اختصاصی " + item.symbol + ": " + value);
      }));
    }
    lines.push("", "ارزیابی معامله برای همه نمادها تابع کنترل‌های تازگی و کفایت شواهد است؛ رتبه پژوهشی سیگنال معامله نیست.");
  }

  if (sharedLimitations.length) {
    lines.push("", "محدودیت‌های مشترک (بدون تکرار):");
    sharedLimitations.forEach((value) => lines.push("• " + value));
  }
  const qualityNotes = uniqueStrings(snapshot.qualityNotes);
  if (qualityNotes.length) {
    lines.push("", "کیفیت داده و منبع:");
    qualityNotes.forEach((note) => lines.push("• " + note));
  }
  lines.push("", "هیچ سفارش معاملاتی ثبت، ویرایش یا لغو نشده است.");
  return lines.join("\n");
}
