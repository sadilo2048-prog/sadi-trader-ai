export type TradeHorizon = "intraday_1_2d" | "swing_3_7d" | "position_1_4w";
export type Candle = {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};
export type SourceQuote = {
  source: string;
  isin: string | null;
  price: number;
  sourceTimestamp: string | null;
};
export type TradeAnalysisInput = {
  symbol: string;
  isin: string | null;
  horizon: TradeHorizon;
  nowMs: number;
  quotes: SourceQuote[];
  candles: {
    "1m"?: Candle[];
    "5m"?: Candle[];
    "15m"?: Candle[];
    "1d"?: Candle[];
  };
  adjustedDailyHistoryVerified: boolean;
  orderBook: {
    bestBid: number | null;
    bestAsk: number | null;
    bidDepth: number | null;
    askDepth: number | null;
  } | null;
  turnover: number | null;
  capitalToman: number;
  maxRiskPct: number;
  maxPositionPct: number;
  feePctPerSide: number;
  slippagePctPerSide: number;
};
export type TradeAnalysis = {
  symbol: string;
  horizon: TradeHorizon;
  status: "blocked" | "watch" | "candidate";
  score: number | null;
  currentPrice: number | null;
  support: number | null;
  resistance: number | null;
  atr: number | null;
  entryLow: number | null;
  entryHigh: number | null;
  stopLoss: number | null;
  target1: number | null;
  target2: number | null;
  estimatedHoldingTradingDays: { min: number; max: number } | null;
  positionShares: number | null;
  capitalAtRiskToman: number | null;
  estimatedNetProfitAtTarget1Toman: number | null;
  estimatedNetProfitAtTarget2Toman: number | null;
  estimatedLossAtStopToman: number | null;
  missingEvidence: string[];
  reasons: string[];
  disclaimer: string;
};

const HORIZON_DAYS: Record<TradeHorizon, { min: number; max: number; maxQuoteAgeSeconds: number }> = {
  intraday_1_2d: { min: 1, max: 2, maxQuoteAgeSeconds: 120 },
  swing_3_7d: { min: 3, max: 7, maxQuoteAgeSeconds: 900 },
  position_1_4w: { min: 5, max: 20, maxQuoteAgeSeconds: 3600 },
};

function finitePositive(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function validCandles(rows: Candle[] | undefined): Candle[] {
  if (!rows) return [];
  return rows.filter((c) =>
    Number.isFinite(Date.parse(c.timestamp)) &&
    finitePositive(c.open) && finitePositive(c.high) && finitePositive(c.low) &&
    finitePositive(c.close) && Number.isFinite(c.volume) && c.volume >= 0 &&
    c.high >= Math.max(c.open, c.close, c.low) &&
    c.low <= Math.min(c.open, c.close, c.high)
  ).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}

function mean(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)))];
}

function calculateAtr(rows: Candle[], period = 14): number | null {
  if (rows.length < period + 1) return null;
  const ranges = rows.slice(-period).map((candle, index) => {
    const previous = rows[rows.length - period + index - 1].close;
    return Math.max(candle.high - candle.low, Math.abs(candle.high - previous), Math.abs(candle.low - previous));
  });
  return mean(ranges);
}

function sourceValidation(input: TradeAnalysisInput): { price: number | null; missing: string[] } {
  const requiredAge = HORIZON_DAYS[input.horizon].maxQuoteAgeSeconds * 1000;
  const valid = input.quotes.filter((quote) => {
    const timestamp = quote.sourceTimestamp ? Date.parse(quote.sourceTimestamp) : Number.NaN;
    return quote.source.trim().length > 0 &&
      input.isin !== null && quote.isin === input.isin &&
      finitePositive(quote.price) &&
      Number.isFinite(timestamp) &&
      timestamp <= input.nowMs &&
      input.nowMs - timestamp <= requiredAge;
  });
  const distinctSources = new Set(valid.map((quote) => quote.source));
  const missing: string[] = [];
  if (input.isin === null) missing.push("شناسه یکتای معتبر نماد (ISIN)");
  if (distinctSources.size < 2) missing.push("حداقل دو منبع مستقل با timestamp تازه و شناسه یکسان");
  const prices = valid.map((quote) => quote.price);
  if (prices.length >= 2) {
    const center = mean(prices);
    const deviationPct = center > 0 ? ((Math.max(...prices) - Math.min(...prices)) / center) * 100 : Infinity;
    if (deviationPct > 1) missing.push("رفع اختلاف بیش از ۱٪ بین منابع قیمت");
  }
  return { price: missing.length ? null : mean(prices), missing };
}

function estimateTradePlan(
  price: number,
  support: number,
  resistance: number,
  atr: number,
  input: TradeAnalysisInput,
  score: number,
  reasons: string[],
): TradeAnalysis {
  const entryLow = support;
  const entryHigh = Math.min(price, support + atr * 0.35);
  const validEntryZone = entryHigh >= entryLow;
  const stopLoss = Math.min(support - atr * 0.5, entryLow - atr * 0.5);
  const riskPerShare = Math.max(0, entryLow - stopLoss);
  const target1 = Math.min(resistance, entryLow + riskPerShare * 1.5);
  const target2 = Math.min(resistance + atr, entryLow + riskPerShare * 2.5);
  const riskBudget = input.capitalToman * (input.maxRiskPct / 100);
  const riskShares = riskPerShare > 0 ? Math.floor(riskBudget / riskPerShare) : 0;
  const capitalShares = entryHigh > 0 ? Math.floor((input.capitalToman * input.maxPositionPct / 100) / entryHigh) : 0;
  const positionShares = validEntryZone ? Math.max(0, Math.min(riskShares, capitalShares)) : 0;
  const costPct = (input.feePctPerSide + input.slippagePctPerSide) / 100;
  const netReturn = (target: number) => ((target - entryLow) / entryLow - costPct * 2) * positionShares * entryLow;
  const estimatedLoss = (entryLow - stopLoss + entryLow * costPct * 2) * positionShares;
  const scoreEligible = score >= 65 && validEntryZone && target1 > entryLow && positionShares > 0;
  return {
    symbol: input.symbol,
    horizon: input.horizon,
    status: scoreEligible ? "candidate" : "watch",
    score,
    currentPrice: price,
    support,
    resistance,
    atr,
    entryLow,
    entryHigh,
    stopLoss,
    target1,
    target2,
    estimatedHoldingTradingDays: HORIZON_DAYS[input.horizon],
    positionShares,
    capitalAtRiskToman: estimatedLoss,
    estimatedNetProfitAtTarget1Toman: netReturn(target1),
    estimatedNetProfitAtTarget2Toman: netReturn(target2),
    estimatedLossAtStopToman: estimatedLoss,
    missingEvidence: [],
    reasons,
    disclaimer: "سناریوی محاسباتی مشروط است، پیش‌بینی قطعی یا تضمین سود نیست؛ پیش از معامله قیمت، صف، کارمزد و قابلیت اجرا را دوباره بررسی کنید.",
  };
}

/**
 * Fail-closed multi-horizon analysis. It only creates a candidate when source
 * identity/freshness, price agreement and the required candle/order-book data
 * are present. It never fabricates missing market observations.
 */
export function analyzeTradeOpportunity(input: TradeAnalysisInput): TradeAnalysis {
  const validation = sourceValidation(input);
  const missing = [...validation.missing];
  const intraday = input.horizon === "intraday_1_2d";
  const history = intraday ? validCandles(input.candles["5m"]) : validCandles(input.candles["1d"]);
  const minimumCandles = intraday ? 30 : 30;
  if (history.length < minimumCandles) missing.push(intraday ? "حداقل ۳۰ کندل معتبر ۵ دقیقه‌ای" : "حداقل ۳۰ کندل روزانه معتبر");
  const latestHistoryMs = history.length ? Date.parse(history[history.length - 1].timestamp) : Number.NaN;
  const maxHistoryAgeMs = intraday ? 30 * 60_000 : 7 * 24 * 60 * 60_000;
  if (!Number.isFinite(latestHistoryMs) || latestHistoryMs > input.nowMs || input.nowMs - latestHistoryMs > maxHistoryAgeMs) {
    missing.push("آخرین کندل تازه و هم‌زمان با وضعیت فعلی بازار");
  }
  if (!intraday && !input.adjustedDailyHistoryVerified) missing.push("تاریخچه روزانه تعدیل‌شده و رویدادهای شرکتی تأییدشده");
  if (intraday) {
    const oneMinute = validCandles(input.candles["1m"]);
    const fifteenMinute = validCandles(input.candles["15m"]);
    if (oneMinute.length < 30) missing.push("حداقل ۳۰ کندل ۱ دقیقه‌ای");
    if (fifteenMinute.length < 30) missing.push("حداقل ۳۰ کندل ۱۵ دقیقه‌ای");
    for (const [label, rows] of [["۱ دقیقه‌ای", oneMinute], ["۱۵ دقیقه‌ای", fifteenMinute]] as const) {
      const latest = rows.length ? Date.parse(rows[rows.length - 1].timestamp) : Number.NaN;
      if (!Number.isFinite(latest) || latest > input.nowMs || input.nowMs - latest > maxHistoryAgeMs) {
        missing.push(`آخرین کندل تازه ${label}`);
      }
    }
  }
  if (!finitePositive(input.turnover)) missing.push("ارزش معاملات معتبر برای ارزیابی نقدشوندگی");
  if (!input.orderBook || !finitePositive(input.orderBook.bestBid) || !finitePositive(input.orderBook.bestAsk) ||
      input.orderBook.bestAsk < input.orderBook.bestBid ||
      !finitePositive(input.orderBook.bidDepth) || !finitePositive(input.orderBook.askDepth)) {
    missing.push("دفتر سفارش معتبر و عمق دو سمت بازار");
  }
  if (!finitePositive(input.capitalToman) ||
      !Number.isFinite(input.maxRiskPct) || input.maxRiskPct <= 0 || input.maxRiskPct > 5 ||
      !Number.isFinite(input.maxPositionPct) || input.maxPositionPct <= 0 || input.maxPositionPct > 100 ||
      !Number.isFinite(input.feePctPerSide) || input.feePctPerSide < 0 ||
      !Number.isFinite(input.slippagePctPerSide) || input.slippagePctPerSide < 0) {
    missing.push("تنظیمات معتبر سرمایه، ریسک، کارمزد و لغزش قیمت");
  }
  if (missing.length || validation.price === null) {
    return {
      symbol: input.symbol, horizon: input.horizon, status: "blocked", score: null,
      currentPrice: null, support: null, resistance: null, atr: null,
      entryLow: null, entryHigh: null, stopLoss: null, target1: null, target2: null,
      estimatedHoldingTradingDays: null, positionShares: null, capitalAtRiskToman: null,
      estimatedNetProfitAtTarget1Toman: null, estimatedNetProfitAtTarget2Toman: null,
      estimatedLossAtStopToman: null, missingEvidence: [...new Set(missing)],
      reasons: ["شواهد کافی و قابل اتکا برای پیشنهاد معاملاتی وجود ندارد."],
      disclaimer: "تحلیل مسدود است؛ داده ناقص یا کهنه نباید به سیگنال خرید یا فروش تبدیل شود.",
    };
  }

  const closes = history.map((candle) => candle.close);
  const recent = history.slice(-20);
  const support = percentile(recent.map((candle) => candle.low), 0.2)!;
  const resistance = percentile(recent.map((candle) => candle.high), 0.8)!;
  const atr = calculateAtr(history);
  if (!atr || !finitePositive(atr) || resistance <= support) {
    return {
      symbol: input.symbol, horizon: input.horizon, status: "blocked", score: null,
      currentPrice: validation.price, support: null, resistance: null, atr: null,
      entryLow: null, entryHigh: null, stopLoss: null, target1: null, target2: null,
      estimatedHoldingTradingDays: null, positionShares: null, capitalAtRiskToman: null,
      estimatedNetProfitAtTarget1Toman: null, estimatedNetProfitAtTarget2Toman: null,
      estimatedLossAtStopToman: null, missingEvidence: ["ساختار قیمت یا ATR معتبر"],
      reasons: ["ساختار حمایت و مقاومت قابل محاسبه نیست."],
      disclaimer: "تحلیل مسدود است؛ داده ناقص یا کهنه نباید به سیگنال خرید یا فروش تبدیل شود.",
    };
  }

  const price = validation.price;
  const volumeBaseline = mean(history.slice(-21, -1).map((candle) => candle.volume));
  const relativeVolume = volumeBaseline > 0 ? history[history.length - 1].volume / volumeBaseline : 0;
  const momentumPct = closes.length >= 6 ? ((closes[closes.length - 1] / closes[closes.length - 6]) - 1) * 100 : 0;
  const spreadPct = ((input.orderBook!.bestAsk! - input.orderBook!.bestBid!) / price) * 100;
  const supportDistanceAtr = Math.abs(price - support) / atr;
  const resistanceRoomAtr = (resistance - price) / atr;
  const score = Math.max(0, Math.min(100,
    (supportDistanceAtr <= 0.6 ? 30 : supportDistanceAtr <= 1.2 ? 18 : 5) +
    (momentumPct > 0 ? 20 : momentumPct > -1 ? 10 : 0) +
    (relativeVolume >= 1.5 ? 20 : relativeVolume >= 1 ? 12 : 4) +
    (spreadPct <= 0.3 ? 15 : spreadPct <= 0.7 ? 8 : 0) +
    (resistanceRoomAtr >= 2 ? 15 : resistanceRoomAtr >= 1 ? 8 : 0)
  ));
  const reasons = [
    `فاصله قیمت تا حمایت: ${supportDistanceAtr.toFixed(2)} برابر ATR`,
    `حجم نسبی نسبت به میانگین ۲۰ کندل: ${relativeVolume.toFixed(2)} برابر`,
    `مومنتوم دوره اخیر: ${momentumPct.toFixed(2)}٪`,
    `فاصله خرید و فروش: ${spreadPct.toFixed(2)}٪`,
  ];
  return estimateTradePlan(price, support, resistance, atr, input, score, reasons);
}
