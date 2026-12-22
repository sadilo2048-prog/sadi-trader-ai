import type { Candle } from "./trade-analysis";

export type MarketRegimeInput = {
  indexCandles: Candle[];
  indexSourceTimestamp: string | null;
  nowMs: number;
  advances: number | null;
  declines: number | null;
  unchanged: number | null;
  breadthSourceTimestamp: string | null;
  marketTurnover: number | null;
  average20DayTurnover: number | null;
  turnoverSourceTimestamp: string | null;
};

export type MarketRegime = {
  regime: "bullish" | "neutral" | "bearish" | "high_volatility" | "unknown";
  riskPosture: "normal" | "cautious" | "defensive";
  confidence: number | null;
  allowNewCandidates: boolean;
  close: number | null;
  sma20: number | null;
  sma50: number | null;
  atrPct: number | null;
  realizedVolatilityPct: number | null;
  breadthPct: number | null;
  turnoverRatio: number | null;
  missingEvidence: string[];
  reasons: string[];
};

export type MarketRegimeThresholds = {
  maxIndexAgeMs: number;
  maxBreadthAgeMs: number;
  maxTurnoverAgeMs: number;
  highAtrPct: number;
  highRealizedVolatilityPct: number;
  bullishBreadthPct: number;
  bearishBreadthPct: number;
};

const DEFAULT_THRESHOLDS: MarketRegimeThresholds = {
  maxIndexAgeMs: 24 * 60 * 60_000,
  maxBreadthAgeMs: 30 * 60_000,
  maxTurnoverAgeMs: 30 * 60_000,
  highAtrPct: 4,
  highRealizedVolatilityPct: 30,
  bullishBreadthPct: 55,
  bearishBreadthPct: 45,
};

function validCandles(rows: Candle[]): Candle[] {
  return rows.filter((c) =>
    Number.isFinite(Date.parse(c.timestamp)) &&
    Number.isFinite(c.open) && c.open > 0 &&
    Number.isFinite(c.high) && c.high > 0 &&
    Number.isFinite(c.low) && c.low > 0 &&
    Number.isFinite(c.close) && c.close > 0 &&
    Number.isFinite(c.volume) && c.volume >= 0 &&
    c.high >= Math.max(c.open, c.close, c.low) &&
    c.low <= Math.min(c.open, c.close, c.high)
  ).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}

function mean(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function fresh(timestamp: string | null, nowMs: number, maxAgeMs: number): boolean {
  const ms = timestamp ? Date.parse(timestamp) : Number.NaN;
  return Number.isFinite(ms) && ms <= nowMs && nowMs - ms <= maxAgeMs;
}

function emptyResult(missingEvidence: string[]): MarketRegime {
  return {
    regime: "unknown", riskPosture: "defensive", confidence: null,
    allowNewCandidates: false, close: null, sma20: null, sma50: null,
    atrPct: null, realizedVolatilityPct: null, breadthPct: null,
    turnoverRatio: null, missingEvidence, reasons: ["رژیم بازار به علت کمبود داده معتبر قابل تشخیص نیست."],
  };
}

/**
 * Context layer inspired by institutional market-risk practice:
 * index trend, breadth, volatility and turnover are evaluated independently.
 * Missing or stale context blocks new candidates; it never creates a signal.
 */
export function assessMarketRegime(
  input: MarketRegimeInput,
  thresholds: Partial<MarketRegimeThresholds> = {},
): MarketRegime {
  const limits = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const missing: string[] = [];
  const candles = validCandles(input.indexCandles);
  if (candles.length < 50) missing.push("حداقل ۵۰ کندل روزانه معتبر شاخص بازار");
  if (!fresh(input.indexSourceTimestamp, input.nowMs, limits.maxIndexAgeMs)) missing.push("زمان تازه و معتبر داده شاخص");
  if (![input.advances, input.declines, input.unchanged].every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)) {
    missing.push("تعداد معتبر نمادهای مثبت، منفی و بدون تغییر");
  }
  if (!fresh(input.breadthSourceTimestamp, input.nowMs, limits.maxBreadthAgeMs)) missing.push("زمان تازه داده پهنای بازار");
  if (!(typeof input.marketTurnover === "number" && Number.isFinite(input.marketTurnover) && input.marketTurnover > 0) ||
      !(typeof input.average20DayTurnover === "number" && Number.isFinite(input.average20DayTurnover) && input.average20DayTurnover > 0)) {
    missing.push("ارزش معاملات فعلی و میانگین ۲۰روزه بازار");
  }
  if (!fresh(input.turnoverSourceTimestamp, input.nowMs, limits.maxTurnoverAgeMs)) missing.push("زمان تازه ارزش معاملات بازار");
  if (missing.length) return emptyResult(missing);

  const close = candles[candles.length - 1].close;
  const sma20 = mean(candles.slice(-20).map((c) => c.close))!;
  const sma50 = mean(candles.slice(-50).map((c) => c.close))!;
  const tr = candles.slice(-14).map((c, i) => {
    const prev = candles[candles.length - 14 + i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
  });
  const atrPct = (mean(tr)! / close) * 100;
  const returns = candles.slice(-21).slice(1).map((c, i) =>
    Math.log(c.close / candles[candles.length - 21 + i].close)
  );
  const realizedVolatilityPct = Math.sqrt(returns.reduce((sum, r) => sum + r * r, 0) / returns.length) * Math.sqrt(252) * 100;
  const totalBreadth = input.advances! + input.declines! + input.unchanged!;
  const breadthPct = totalBreadth > 0 ? (input.advances! / totalBreadth) * 100 : null;
  const turnoverRatio = input.marketTurnover! / input.average20DayTurnover!;
  if (breadthPct === null) return emptyResult(["پهنای بازار قابل محاسبه نیست؛ تعداد کل نمادها صفر است."]);

  const highVolatility = atrPct >= limits.highAtrPct || realizedVolatilityPct >= limits.highRealizedVolatilityPct;
  const bullish = close > sma20 && sma20 > sma50 && breadthPct >= limits.bullishBreadthPct;
  const bearish = close < sma20 && sma20 < sma50 && breadthPct <= limits.bearishBreadthPct;
  const regime = highVolatility ? "high_volatility" : bullish ? "bullish" : bearish ? "bearish" : "neutral";
  const riskPosture = highVolatility || bearish ? "defensive" : bullish ? "normal" : "cautious";
  const confidence = Math.round(
    (Number(close > sma20) + Number(sma20 > sma50) + Number(breadthPct >= 50) +
      Number(turnoverRatio >= 0.8) + Number(!highVolatility)) / 5 * 100
  );
  const reasons = [
    `وضعیت شاخص نسبت به میانگین ۲۰روزه: ${close > sma20 ? "بالاتر" : "پایین‌تر"}`,
    `روند میانگین‌های ۲۰ و ۵۰روزه: ${sma20 > sma50 ? "صعودی" : "غیرصعودی"}`,
    `درصد نمادهای مثبت: ${breadthPct.toFixed(1)}٪`,
    `نسبت ارزش معاملات به میانگین ۲۰روزه: ${turnoverRatio.toFixed(2)}`,
    `نوسان تحقق‌یافته سالانه‌شده: ${realizedVolatilityPct.toFixed(2)}٪`,
  ];
  return {
    regime, riskPosture, confidence, allowNewCandidates: regime !== "high_volatility" && regime !== "bearish",
    close, sma20, sma50, atrPct, realizedVolatilityPct, breadthPct, turnoverRatio,
    missingEvidence: [], reasons,
  };
}
