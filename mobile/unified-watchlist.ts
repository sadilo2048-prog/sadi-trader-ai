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
): AssistantEvidence {
  const marketFeatures = items.map((item) => {
    const key = normalizeTickerSymbol(item.symbol);
    const matches = snapshot.rows.filter((row) =>
      (row.normalizedSymbol || normalizeTickerSymbol(row.symbol)) === key
    );
    const row = matches.length === 1 ? matches[0] : null;
    return {
      symbol: item.symbol,
      matchStatus: item.status,
      quote: row ? {
        last: row.last,
        close: row.close,
        yesterday: row.yesterday,
        first: row.first,
        low: row.low,
        high: row.high,
        volume: row.volume,
        turnover: row.turnover,
        tradeCount: row.tradeCount,
        instrumentCode: row.instrumentCode,
        isin: row.isin,
        sourceTimestampCandidate: row.sourceTimestampCandidate,
        sourceTimestampStatus: row.sourceTimestampStatus,
      } : null,
      researchPriorityScore: item.researchPriorityScore,
      rank: item.rank,
      confidence: item.confidence,
      evidenceCoveragePct: item.evidenceCoveragePct,
      reasons: item.reasons,
      limitations: item.limitations,
      tradeAssessment: item.tradeAssessment,
      evidenceFreshness: assessWatchlistSymbolQuality(row, matches.length, Date.parse(generatedAt)).freshness,
      researchAndReadiness: formatResearchAndReadiness(
        item.researchPriorityScore,
        assessWatchlistSymbolQuality(row, matches.length, Date.parse(generatedAt)).readiness,
      ),
    };
  });

  const marketDataStatus = snapshot.status === "unavailable" ? "unavailable" : "partial";
  return {
    generatedAt,
    marketDataStatus,
    sourceObservations: [{
      source: snapshot.source,
      receivedAt: snapshot.receivedAt,
      sourceTimestamp: null,
      identityVerified: false,
      status: snapshot.error ? `${snapshot.status}: ${snapshot.error}` : snapshot.status,
    }],
    marketRegime: {
      session: assessIranMarketSession(new Date(snapshot.receivedAt)),
      status: "not_independently_verified",
    },
    marketFeatures: [{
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
      watchlist: marketFeatures,
    }],
    buyAnalyses: [],
    positionReviews: [],
    codalReports: [],
    limitations: [
      ...snapshot.qualityNotes,
      "زمان دریافت روی گوشی، timestamp منبع نیست؛ تازگی قیمت نمادها تأیید نشده است.",
      "رتبه پژوهشی فقط اولویت بررسی نسبی است و احتمال سود یا توصیه خرید/فروش نیست.",
    "آمادگی بررسی جداگانه محاسبه می‌شود؛ بدون timestamp معتبر نماد و تأیید مستقل وضعیت جلسه، داده زنده اعلام نمی‌شود.",
    "در این مرحله فقط حوزه مظنه پایه به‌صورت محدود وصل است؛ تاریخچه تعدیل‌شده، دفتر سفارش، جریان معاملات، بنیاد/کدال کامل، صنعت/کلان و اخبار هنوز پوشش کامل ندارند.",
      "اطلاعیه‌های کدال، اخبار، عوامل بنیادی، ارز، نرخ بهره و کالاها هنوز در این خروجی خودکار دریافت نشده‌اند.",
      "داده‌های فاقد هویت یکتا یا دارای چند تطبیق از قیمت‌گذاری و رتبه‌بندی معتبر حذف می‌شوند.",
      "هیچ سفارش کارگزاری ثبت، ویرایش یا لغو نمی‌شود.",
    ],
  };
}

export function buildUnifiedWatchlistReport(
  snapshot: MarketSnapshot,
  items: OpportunityResearchItem[],
): string {
  const lines = [
    "SADI TRADER AI | خروجی مشترک پایش آنلاین + دستیار آفلاین",
    `زمان ساخت: ${new Date().toISOString()}`,
    `وضعیت دریافت: ${snapshot.status} · منبع: ${snapshot.source} · HTTP: ${snapshot.httpStatus ?? "نامشخص"}`,
    `دریافت روی گوشی: ${snapshot.receivedAt} · ردیف‌ها: ${snapshot.recordCount} · نمادهای نام‌دار: ${snapshot.symbolCount}`,
    "اعتبار زمانی منبع: تأییدنشده؛ زمان دریافت گوشی جای timestamp منبع را نمی‌گیرد.",
    `واچ‌لیست بررسی‌شده: ${items.length} نماد`,
    "",
  ];
  items.forEach((item) => {
    const key = normalizeTickerSymbol(item.symbol);
    const matches = snapshot.rows.filter((row) =>
      (row.normalizedSymbol || normalizeTickerSymbol(row.symbol)) === key
    );
    const row = matches.length === 1 ? matches[0] : null;
    lines.push(`${item.symbol} | ${item.researchPriorityScore === null ? "امتیاز ناموجود" : `اولویت ${item.researchPriorityScore}/100 · رتبه ${item.rank}`}`);
    lines.push(`تطبیق: ${item.status} · اطمینان: ${item.confidence} · پوشش شواهد موتور رتبه‌بندی: ${item.evidenceCoveragePct}%`);
    const freshness = assessEvidenceFreshness(
      row?.sourceTimestampCandidate ?? null,
      Date.now(),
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
        conflicting: matches.length > 1 ? 1 : 0,
      },
      identityUnique: matches.length === 1,
      conflictsResolved: matches.length <= 1,
    });
    lines.push(`تازگی شواهد: ${freshness.state} · ${freshness.reason}`);
    lines.push(`آمادگی بررسی: ${readiness.state} · موانع: ${readiness.blockers.join("؛ ") || "ندارد"}`);
    lines.push(`اولویت پژوهشی و آمادگی بررسی دو معیار مستقل هستند؛ پوشش الزامی: ${row ? "۱ از ۶ حوزه" : "۰ از ۶ حوزه"}.`);
    if (row) {
      lines.push(`آخرین: ${row.last ?? "ناموجود"} · پایانی: ${row.close ?? "ناموجود"} · روز قبل: ${row.yesterday ?? "ناموجود"}`);
      lines.push(`حجم: ${row.volume ?? "ناموجود"} · ارزش: ${row.turnover ?? "ناموجود"} · معاملات: ${row.tradeCount ?? "ناموجود"}`);
      lines.push(`شناسه ابزار: ${row.instrumentCode ?? "ناموجود"} · زمان نامزد منبع: ${row.sourceTimestampCandidate ?? "ناموجود"} (${row.sourceTimestampStatus})`);
    } else {
      lines.push(matches.length > 1 ? "قیمت نمایش داده نشد: چند ردیف هم‌نام وجود دارد." : "قیمت نمایش داده نشد: نماد در snapshot یکتا پیدا نشد.");
    }
    item.reasons.forEach((reason) => lines.push(`دلیل: ${reason}`));
    item.limitations.forEach((limitation) => lines.push(`محدودیت: ${limitation}`));
    lines.push("ارزیابی معامله: مسدود؛ این گزارش سیگنال خرید/فروش نیست.", "");
  });
  lines.push(...snapshot.qualityNotes.map((note) => `کیفیت داده: ${note}`));
  lines.push("امتیاز اولویت پژوهشی با آمادگی بررسی/معامله یکی نیست؛ امتیاز بالا نمی‌تواند مانع کیفیت داده را دور بزند.");
  lines.push("هیچ سفارش معاملاتی ثبت، ویرایش یا لغو نشده است.");
  return lines.join("\n");
}
