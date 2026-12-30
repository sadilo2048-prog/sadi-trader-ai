import { analyzeTradeOpportunity, type TradeAnalysis, type TradeAnalysisInput } from "./trade-analysis";

export type TradeDecisionAction = "BUY" | "WAIT" | "AVOID";
export type DecisionEvidenceState = "complete" | "blocked";

export type TradeDecisionInput = {
  analysis: TradeAnalysisInput;
  evidence: {
    instrumentId: string | null;
    /** Explicit bridge from the internal instrument ID to the quote ISIN. */
    instrumentIsin: string | null;
    identityVerified: boolean;
    /** Source adapters must explicitly attest these canonical provider families. */
    verifiedQuoteSources: string[];
    sessionOpenConfirmed: boolean;
    candleInstrumentId: string | null;
    orderBookInstrumentId: string | null;
    orderBookTimestamp: string | null;
    orderBookSourceVerified: boolean;
    moneyFlow: {
      instrumentId: string | null;
      sourceTimestamp: string | null;
      sourceVerified: boolean;
      buyVolume: number | null;
      sellVolume: number | null;
    } | null;
  };
  /** Optional stricter ceiling for quote age; never relaxes the horizon default. */
  maxQuoteAgeSeconds?: number;
};

export type TradeDecision = {
  symbol: string;
  action: TradeDecisionAction;
  evidenceState: DecisionEvidenceState;
  confidence: "high" | "moderate" | "none";
  score: number | null;
  analysis: TradeAnalysis;
  entryLow: number | null;
  entryHigh: number | null;
  stopLoss: number | null;
  target1: number | null;
  target2: number | null;
  positionShares: number | null;
  capitalAtRiskToman: number | null;
  blockers: string[];
  reasons: string[];
  manualExecutionOnly: true;
};

const HORIZON_MAX_AGE_SECONDS = {
  intraday_1_2d: 120,
  swing_3_7d: 900,
  position_1_4w: 3600,
} as const;

function explicitTimestampMs(value: string | null | undefined): number | null {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value.trim())) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const date = value.slice(0, 10).split("-").map(Number);
  const calendar = new Date(Date.UTC(date[0], date[1] - 1, date[2]));
  if (calendar.getUTCFullYear() !== date[0] || calendar.getUTCMonth() !== date[1] - 1 ||
      calendar.getUTCDate() !== date[2]) return null;
  return ms;
}

function isFresh(value: string | null | undefined, nowMs: number, maxAgeSeconds: number): boolean {
  const timestamp = explicitTimestampMs(value);
  if (timestamp === null) return false;
  const age = (nowMs - timestamp) / 1000;
  return age >= 0 && age <= maxAgeSeconds;
}

function canonicalSource(value: string): string | null {
  const key = value.trim().toLowerCase().replace(/[ _-]+/g, "");
  if (key === "tsetmc" || key === "tsetmcpub" + "liccdn") return "tsetmc";
  if (key === "tse" || key === "tehranstockexchange") return "tse";
  return null;
}


function hasExpectedCadence(rows: TradeAnalysisInput["candles"]["1m"], expectedSeconds: number): boolean {
  if (!rows || rows.length < 30) return false;
  const timestamps = rows.map((row) => explicitTimestampMs(row.timestamp));
  if (timestamps.some((value) => value === null)) return false;
  const ordered = [...new Set(timestamps as number[])].sort((a, b) => a - b);
  if (ordered.length < 30) return false;
  const intervals = ordered.slice(1).map((value, index) => (value - ordered[index]) / 1000)
    .filter((value) => value > 0).sort((a, b) => a - b);
  if (!intervals.length) return false;
  const median = intervals[Math.floor(intervals.length / 2)];
  return median >= expectedSeconds * 0.5 && median <= expectedSeconds * 1.5;
}

function finitePositive(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

/**
 * Deterministic, fail-closed decision layer.
 * It can produce BUY only from fresh, instrument-matched, independently sourced
 * quotes plus verified candles, order book, spread and client-flow evidence.
 * It never submits, edits or cancels broker orders.
 */
export function decideTrade(input: TradeDecisionInput): TradeDecision {
  const { analysis, evidence } = input;
  const maxAge = Math.min(
    HORIZON_MAX_AGE_SECONDS[analysis.horizon],
    input.maxQuoteAgeSeconds ?? HORIZON_MAX_AGE_SECONDS[analysis.horizon],
  );
  const blockers: string[] = [];
  const quotes = analysis.quotes;
  const verifiedQuoteSources = new Set(evidence.verifiedQuoteSources.map(canonicalSource)
    .filter((value): value is string => value !== null));
  const quoteFresh = quotes.filter((quote) => {
    const source = canonicalSource(quote.source);
    return source !== null && verifiedQuoteSources.has(source) &&
      quote.isin !== null && quote.isin === analysis.isin &&
      finitePositive(quote.price) && isFresh(quote.sourceTimestamp, analysis.nowMs, maxAge);
  });
  const sourceIds = new Set(quoteFresh.map((quote) => canonicalSource(quote.source)).filter((value): value is string => value !== null));
  const freshQuoteTimes = quoteFresh.map((quote) => explicitTimestampMs(quote.sourceTimestamp))
    .filter((value): value is number => value !== null);

  if (!Number.isFinite(analysis.nowMs)) blockers.push("زمان مرجع تحلیل نامعتبر است.");
  if (!evidence.identityVerified || !evidence.instrumentId) blockers.push("هویت یکتای ابزار تأیید نشده است.");
  if (!analysis.isin) blockers.push("ISIN ابزار در داده تحلیل موجود نیست.");
  if (!evidence.instrumentIsin || !analysis.isin || evidence.instrumentIsin !== analysis.isin) {
    blockers.push("پیوند ISIN قیمت با شناسه داخلی ابزار تأیید نشده یا متعارض است.");
  }
  if (sourceIds.size < 2 || quoteFresh.length < 2) blockers.push("حداقل دو منبع مستقلِ تأییدشده (TSETMC و TSE) با قیمت، ISIN و timestamp تازه لازم است.");
  if (freshQuoteTimes.length >= 2 && Math.max(...freshQuoteTimes) - Math.min(...freshQuoteTimes) > 60_000) {
    blockers.push("زمان دو منبع قیمت بیش از ۶۰ ثانیه اختلاف دارد.");
  }
  if (!evidence.sessionOpenConfirmed) blockers.push("باز بودن جلسه معاملاتی از منبع معتبر تأیید نشده است.");
  if (!evidence.candleInstrumentId || evidence.candleInstrumentId !== evidence.instrumentId) {
    blockers.push("شناسه ابزار کندل‌ها با نماد هدف تطبیق ندارد.");
  }
  if (!evidence.orderBookSourceVerified || !evidence.orderBookInstrumentId ||
      evidence.orderBookInstrumentId !== evidence.instrumentId) {
    blockers.push("دفتر سفارش اختصاصی و اعتبارسنجی‌شده برای همین ابزار موجود نیست.");
  }
  if (!isFresh(evidence.orderBookTimestamp, analysis.nowMs, Math.min(maxAge, 120))) {
    blockers.push("timestamp دفتر سفارش معتبر و تازه نیست.");
  }
  const flow = evidence.moneyFlow;
  if (!flow || !flow.sourceVerified || !flow.instrumentId || flow.instrumentId !== evidence.instrumentId ||
      !isFresh(flow.sourceTimestamp, analysis.nowMs, Math.min(maxAge, 120)) ||
      !finitePositive(flow.buyVolume) || !finitePositive(flow.sellVolume)) {
    blockers.push("جریان سفارش حقیقی/حقوقی یا حجم خرید و فروش معتبر و تازه موجود نیست.");
  }
  const candleSets = analysis.horizon === "intraday_1_2d"
    ? [analysis.candles["1m"], analysis.candles["5m"], analysis.candles["15m"]]
    : [analysis.candles["1d"]];
  if (analysis.horizon === "intraday_1_2d") {
    const expected = [
      { label: "۱ دقیقه‌ای", rows: analysis.candles["1m"], seconds: 60 },
      { label: "۵ دقیقه‌ای", rows: analysis.candles["5m"], seconds: 300 },
      { label: "۱۵ دقیقه‌ای", rows: analysis.candles["15m"], seconds: 900 },
    ];
    expected.forEach((item) => {
      if (!hasExpectedCadence(item.rows, item.seconds)) {
        blockers.push(`توالی زمانی کندل‌های ${item.label} با بازه واقعی آن تطبیق ندارد.`);
      }
    });
  }
  const candleRows = candleSets.flatMap((rows) => rows ?? []);
  if (candleRows.some((candle) => {
    const time = explicitTimestampMs(candle.timestamp);
    return time === null || time > analysis.nowMs;
  })) blockers.push("یک یا چند timestamp کندل نامعتبر یا فاقد منطقه زمانی صریح است.");

  const computed = analyzeTradeOpportunity(analysis);
  blockers.push(...computed.missingEvidence.map((item) => `تحلیل پایه: ${item}`));
  if (computed.status === "blocked") blockers.push("تحلیل پایه به دلیل کمبود شواهد مسدود است.");

  const base = {
    symbol: analysis.symbol,
    evidenceState: "blocked" as const,
    confidence: "none" as const,
    score: computed.score,
    analysis: computed,
    entryLow: computed.entryLow,
    entryHigh: computed.entryHigh,
    stopLoss: computed.stopLoss,
    target1: computed.target1,
    target2: computed.target2,
    positionShares: computed.positionShares,
    capitalAtRiskToman: computed.capitalAtRiskToman,
    blockers: unique(blockers),
    reasons: [...computed.reasons],
    manualExecutionOnly: true as const,
  };

  if (blockers.length) {
    return { ...base, action: "WAIT", evidenceState: "blocked" };
  }

  const buyVolume = flow!.buyVolume!;
  const sellVolume = flow!.sellVolume!;
  const flowRatio = buyVolume / sellVolume;
  const bidDepth = analysis.orderBook?.bidDepth ?? 0;
  const askDepth = analysis.orderBook?.askDepth ?? 0;
  const depthRatio = bidDepth / askDepth;

  if (flowRatio <= 0.9 || depthRatio < 0.75 || (computed.score ?? 0) < 40) {
    return {
      ...base,
      action: "AVOID",
      evidenceState: "complete",
      confidence: "moderate",
      blockers: [],
      reasons: [...base.reasons, `فشار جریان خرید/فروش: ${flowRatio.toFixed(2)}؛ نسبت عمق خرید/فروش: ${depthRatio.toFixed(2)}.`,
        "شواهد کامل است اما شرایط ورود از آستانه‌های محافظه‌کارانه عبور نمی‌کند."],
    };
  }

  const buyEligible = computed.status === "candidate" &&
    (computed.score ?? 0) >= 70 &&
    flowRatio >= 1.1 &&
    depthRatio >= 1.05 &&
    computed.positionShares !== null && computed.positionShares > 0 &&
    computed.stopLoss !== null && computed.target1 !== null &&
    computed.target1 > (computed.entryLow ?? Infinity);

  if (!buyEligible) {
    return {
      ...base,
      action: "WAIT",
      evidenceState: "complete",
      confidence: "moderate",
      blockers: [],
      reasons: [...base.reasons, `نسبت جریان خرید به فروش: ${flowRatio.toFixed(2)}؛ نسبت عمق خرید به فروش: ${depthRatio.toFixed(2)}.`,
        "شواهد کامل است، اما شروط هم‌زمان ورود تأیید نشده‌اند."],
    };
  }

  return {
    ...base,
    action: "BUY",
    evidenceState: "complete",
    confidence: flowRatio >= 1.25 && depthRatio >= 1.2 && (computed.score ?? 0) >= 80 ? "high" : "moderate",
    blockers: [],
    reasons: [...base.reasons,
      `نسبت جریان خرید به فروش: ${flowRatio.toFixed(2)}.`,
      `نسبت عمق خرید به فروش: ${depthRatio.toFixed(2)}.`,
      "تمام گیت‌های هویت، تازگی، کندل، دفتر سفارش، فاصله قیمت و جریان سفارش تأیید شده‌اند."],
  };
}

export function formatTradeDecision(decision: TradeDecision): string {
  const actionLabel: Record<TradeDecisionAction, string> = {
    BUY: "تصمیم موتور: خرید مشروط",
    WAIT: "تصمیم موتور: انتظار؛ شواهد یا شروط کافی نیست",
    AVOID: "تصمیم موتور: عدم ورود",
  };
  const lines = [
    `${decision.symbol} | ${actionLabel[decision.action]}`,
    `وضعیت شواهد: ${decision.evidenceState} · اطمینان: ${decision.confidence}`,
    `امتیاز تحلیل: ${decision.score ?? "ناموجود"}`,
  ];
  if (decision.action === "BUY") {
    lines.push(
      `محدوده ورود: ${decision.entryLow} تا ${decision.entryHigh}`,
      `حد ضرر: ${decision.stopLoss}`,
      `هدف اول: ${decision.target1} · هدف دوم: ${decision.target2}`,
      `حجم محاسباتی: ${decision.positionShares} سهم`,
      `ریسک برآوردی: ${decision.capitalAtRiskToman} تومان`,
    );
  }
  decision.blockers.forEach((item) => lines.push(`مانع: ${item}`));
  decision.reasons.forEach((item) => lines.push(`دلیل: ${item}`));
  lines.push("اجرای سفارش فقط دستی و با تأیید کاربر انجام می‌شود؛ برنامه هیچ سفارشی ثبت، ویرایش یا لغو نمی‌کند.");
  return lines.join("\n");
}
