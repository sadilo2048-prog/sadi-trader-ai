import type { Candle } from "./trade-analysis";
import type { MarketRegime } from "./market-regime";

export type MarketFeaturesInput = {
  symbol: string;
  instrumentId: string | null;
  instrumentIdentityVerified: boolean;
  stockDaily: Candle[];
  stockIntraday5m: Candle[];
  benchmarkDaily: Candle[];
  stockSourceTimestamp: string | null;
  intradaySourceTimestamp: string | null;
  benchmarkSourceTimestamp: string | null;
  nowMs: number;
  bestBid: number | null;
  bestAsk: number | null;
  bidDepth: number | null;
  askDepth: number | null;
  currentTurnover: number | null;
  average20DayTurnover: number | null;
  marketRegime: MarketRegime;
};

export type MarketFeatures = {
  status: "blocked" | "assessable";
  symbol: string;
  score: number | null;
  ema20: number | null;
  ema50: number | null;
  rsi14: number | null;
  macdHistogram: number | null;
  bollingerPosition: number | null;
  atrPct: number | null;
  relativeVolume20: number | null;
  relativeStrength20Pct: number | null;
  spreadPct: number | null;
  orderBookImbalance: number | null;
  liquidityRatio: number | null;
  missingEvidence: string[];
  reasons: string[];
};

function validCandles(rows: Candle[]): Candle[] {
  return rows.filter((c) =>
    Number.isFinite(Date.parse(c.timestamp)) && Number.isFinite(c.open) && c.open > 0 &&
    Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close) &&
    c.low > 0 && c.high >= Math.max(c.open, c.close, c.low) &&
    c.low <= Math.min(c.open, c.close, c.high) &&
    Number.isFinite(c.volume) && c.volume >= 0
  ).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}
function mean(values: number[]): number { return values.reduce((s, v) => s + v, 0) / values.length; }
function ema(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const alpha = 2 / (period + 1);
  let value = mean(values.slice(0, period));
  for (const next of values.slice(period)) value = next * alpha + value * (1 - alpha);
  return value;
}
function rsi(values: number[], period = 14): number | null {
  if (values.length < period + 1) return null;
  let avgGain = 0, avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    if (change > 0) avgGain += change;
    else avgLoss -= change;
  }
  avgGain /= period;
  avgLoss /= period;
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(0, change)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(0, -change)) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}
function atrPct(rows: Candle[], period = 14): number | null {
  if (rows.length < period + 1) return null;
  const ranges = rows.slice(-period).map((c, i) => {
    const previous = rows[rows.length - period + i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - previous), Math.abs(c.low - previous));
  });
  return mean(ranges) / rows[rows.length - 1].close * 100;
}
function fresh(timestamp: string | null, now: number, maxAge: number): boolean {
  const ms = timestamp ? Date.parse(timestamp) : Number.NaN;
  return Number.isFinite(ms) && ms <= now && now - ms <= maxAge;
}
function blocked(symbol: string, missing: string[]): MarketFeatures {
  return {
    status: "blocked", symbol, score: null, ema20: null, ema50: null, rsi14: null,
    macdHistogram: null, bollingerPosition: null, atrPct: null, relativeVolume20: null,
    relativeStrength20Pct: null, spreadPct: null, orderBookImbalance: null,
    liquidityRatio: null, missingEvidence: [...new Set(missing)],
    reasons: ["ویژگی‌های بازار به علت کمبود یا کهنگی داده قابل محاسبه نیستند."],
  };
}

/** Multi-factor feature extraction. It scores evidence, not guaranteed returns. */
export function calculateMarketFeatures(input: MarketFeaturesInput): MarketFeatures {
  const daily = validCandles(input.stockDaily);
  const intraday = validCandles(input.stockIntraday5m);
  const benchmark = validCandles(input.benchmarkDaily);
  const missing: string[] = [];
  if (!input.instrumentIdentityVerified || !input.instrumentId) missing.push("هویت یکتای ابزار تأییدشده");
  if (daily.length < 50) missing.push("حداقل ۵۰ کندل روزانه معتبر سهم");
  if (intraday.length < 30) missing.push("حداقل ۳۰ کندل ۵دقیقه‌ای سهم");
  if (benchmark.length < 21) missing.push("حداقل ۲۱ کندل روزانه شاخص مبنا");
  if (!fresh(input.stockSourceTimestamp, input.nowMs, 24 * 60 * 60_000)) missing.push("زمان تازه داده سهم");
  if (!fresh(input.intradaySourceTimestamp, input.nowMs, 30 * 60_000)) missing.push("زمان تازه داده درون‌روزی");
  if (!fresh(input.benchmarkSourceTimestamp, input.nowMs, 24 * 60 * 60_000)) missing.push("زمان تازه شاخص مبنا");
  if (!input.marketRegime.allowNewCandidates || input.marketRegime.regime === "unknown") missing.push("رژیم بازار مجاز برای بررسی فرصت خرید");
  if (!(input.bestBid && input.bestBid > 0 && input.bestAsk && input.bestAsk >= input.bestBid &&
        input.bidDepth && input.bidDepth > 0 && input.askDepth && input.askDepth > 0)) missing.push("دفتر سفارش معتبر و عمق دو سمت");
  if (!(input.currentTurnover && input.currentTurnover > 0 && input.average20DayTurnover && input.average20DayTurnover > 0)) missing.push("ارزش معاملات و میانگین ۲۰روزه معتبر");
  if (missing.length) return blocked(input.symbol, missing);

  const closes = daily.map(c => c.close);
  const ema20 = ema(closes, 20)!;
  const ema50 = ema(closes, 50)!;
  const rsi14 = rsi(closes)!;
  const macdSeries: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    const shortEma = ema(closes.slice(0, i + 1), 12);
    const longEma = ema(closes.slice(0, i + 1), 26);
    if (shortEma !== null && longEma !== null) macdSeries.push(shortEma - longEma);
  }
  const macdLine = macdSeries.length ? macdSeries[macdSeries.length - 1] : null;
  const macdSignal = ema(macdSeries, 9);
  const macdHistogram = macdLine === null || macdSignal === null ? null : macdLine - macdSignal;
  const last20 = closes.slice(-20);
  const mid = mean(last20);
  const variance = mean(last20.map(v => (v - mid) ** 2));
  const std = Math.sqrt(variance);
  const bollingerPosition = std > 0 ? (closes[closes.length - 1] - (mid - 2 * std)) / (4 * std) : 0.5;
  const atr = atrPct(daily)!;
  const volumeBase = mean(daily.slice(-21, -1).map(c => c.volume));
  const relativeVolume20 = volumeBase > 0 ? daily[daily.length - 1].volume / volumeBase : null;
  const stockReturn = (closes[closes.length - 1] / closes[closes.length - 21] - 1) * 100;
  const benchmarkCloses = benchmark.map(c => c.close);
  const benchmarkReturn = (benchmarkCloses[benchmarkCloses.length - 1] / benchmarkCloses[benchmarkCloses.length - 21] - 1) * 100;
  const relativeStrength20Pct = stockReturn - benchmarkReturn;
  const price = intraday[intraday.length - 1].close;
  const spreadPct = ((input.bestAsk! - input.bestBid!) / price) * 100;
  const orderBookImbalance = (input.bidDepth! - input.askDepth!) / (input.bidDepth! + input.askDepth!);
  const liquidityRatio = input.currentTurnover! / input.average20DayTurnover!;
  const trend = closes[closes.length - 1] > ema20 && ema20 > ema50;
  const momentum = rsi14 >= 50 && rsi14 <= 72 && (macdHistogram ?? -1) > 0;
  const volume = relativeVolume20 !== null && relativeVolume20 >= 1.2;
  const relative = relativeStrength20Pct > 0;
  const book = orderBookImbalance > 0 && spreadPct <= 0.7;
  const liquid = liquidityRatio >= 0.8;
  const score = Math.round(100 * (
    Number(trend) * 0.25 + Number(momentum) * 0.2 + Number(volume) * 0.15 +
    Number(relative) * 0.15 + Number(book) * 0.15 + Number(liquid) * 0.1
  ));
  return {
    status: "assessable", symbol: input.symbol, score, ema20, ema50, rsi14,
    macdHistogram, bollingerPosition, atrPct: atr, relativeVolume20,
    relativeStrength20Pct, spreadPct, orderBookImbalance, liquidityRatio,
    missingEvidence: [],
    reasons: [
      `روند EMA20/EMA50: ${trend ? "هم‌جهت صعودی" : "تأیید نشده"}`,
      `RSI(14): ${rsi14.toFixed(1)}`,
      `حجم نسبی ۲۰روزه: ${relativeVolume20 === null ? "ناموجود" : relativeVolume20.toFixed(2)}`,
      `قدرت نسبی در برابر شاخص: ${relativeStrength20Pct.toFixed(2)}٪`,
      `عدم‌تعادل عمق سفارش: ${orderBookImbalance.toFixed(2)}`,
      `فاصله بهترین خرید/فروش: ${spreadPct.toFixed(2)}٪`,
    ],
  };
}
