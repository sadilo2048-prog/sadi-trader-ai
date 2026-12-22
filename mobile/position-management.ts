import type { Candle } from "./trade-analysis";
import type { MarketRegime } from "./market-regime";

export type PositionHorizon = "intraday_1_2d" | "swing_3_7d" | "position_1_4w";
export type PositionReview = {
  status: "blocked" | "hold" | "trim" | "exit";
  symbol: string;
  netPnlPct: number | null;
  netPnlToman: number | null;
  stopPrice: number | null;
  trailingStop: number | null;
  targetReached: "none" | "target1" | "target2";
  reasons: string[];
  missingEvidence: string[];
  manualActionOnly: true;
};

export type PositionReviewInput = {
  symbol: string;
  instrumentId: string | null;
  identityVerified: boolean;
  quantity: number;
  averageCostToman: number;
  currentPrice: number;
  sourceTimestamp: string | null;
  nowMs: number;
  entryTimestamp: string;
  horizon: PositionHorizon;
  hardStopPrice: number | null;
  target1: number | null;
  target2: number | null;
  highestCloseSinceEntry: number | null;
  dailyCandles: Candle[];
  feePctPerSide: number;
  slippagePctPerSide: number;
  marketRegime: MarketRegime;
};

const HORIZON_MS: Record<PositionHorizon, number> = {
  intraday_1_2d: 2 * 24 * 60 * 60_000,
  swing_3_7d: 7 * 24 * 60 * 60_000,
  position_1_4w: 28 * 24 * 60 * 60_000,
};
function fresh(timestamp: string | null, now: number): boolean {
  const ms = timestamp ? Date.parse(timestamp) : Number.NaN;
  return Number.isFinite(ms) && ms <= now && now - ms <= 15 * 60_000;
}
function validCandles(rows: Candle[]): Candle[] {
  return rows.filter(c => Number.isFinite(Date.parse(c.timestamp)) && c.close > 0 &&
    c.high >= c.close && c.low > 0 && c.low <= c.close && c.volume >= 0)
    .sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp));
}

/** Read-only position review; it never submits, modifies or cancels broker orders. */
export function reviewOpenPosition(input: PositionReviewInput): PositionReview {
  const missing: string[] = [];
  if (!input.identityVerified || !input.instrumentId) missing.push("هویت یکتای ابزار تأییدشده");
  if (!(Number.isFinite(input.quantity) && input.quantity > 0)) missing.push("تعداد معتبر دارایی");
  if (!(Number.isFinite(input.averageCostToman) && input.averageCostToman > 0)) missing.push("بهای تمام‌شده معتبر");
  if (!(Number.isFinite(input.currentPrice) && input.currentPrice > 0)) missing.push("قیمت فعلی معتبر");
  if (!fresh(input.sourceTimestamp, input.nowMs)) missing.push("قیمت تازه و دارای زمان منبع معتبر");
  const entryMs = Date.parse(input.entryTimestamp);
  if (!Number.isFinite(entryMs) || entryMs > input.nowMs) missing.push("زمان ورود معتبر");
  const candles = validCandles(input.dailyCandles);
  if (candles.length < 14) missing.push("حداقل ۱۴ کندل روزانه معتبر برای محاسبه ATR");
  if (!input.marketRegime || input.marketRegime.regime === "unknown") missing.push("رژیم معتبر بازار");
  if (!Number.isFinite(input.feePctPerSide) || input.feePctPerSide < 0 ||
      !Number.isFinite(input.slippagePctPerSide) || input.slippagePctPerSide < 0) missing.push("کارمزد و لغزش معتبر");
  const empty: PositionReview = {
    status:"blocked",symbol:input.symbol,netPnlPct:null,netPnlToman:null,
    stopPrice:null,trailingStop:null,targetReached:"none",reasons:["بررسی موقعیت به دلیل کمبود شواهد مسدود است."],
    missingEvidence:[...new Set(missing)],manualActionOnly:true,
  };
  if (missing.length) return empty;

  const costPct = (input.feePctPerSide + input.slippagePctPerSide) / 100;
  const grossPnlPct = ((input.currentPrice / input.averageCostToman) - 1) * 100;
  const netPnlPct = ((input.currentPrice * (1 - costPct)) / (input.averageCostToman * (1 + costPct)) - 1) * 100;
  const netPnlToman = input.quantity * (input.currentPrice * (1 - costPct) - input.averageCostToman * (1 + costPct));
  const trueRanges = candles.slice(-14).map((c,i)=>{
    const prev=candles[candles.length-14+i-1].close;
    return Math.max(c.high-c.low,Math.abs(c.high-prev),Math.abs(c.low-prev));
  });
  const atr = trueRanges.reduce((s,v)=>s+v,0)/trueRanges.length;
  const trailingStop = input.highestCloseSinceEntry && input.highestCloseSinceEntry > 0
    ? input.highestCloseSinceEntry - 2 * atr : null;
  const stopPrice = input.hardStopPrice && trailingStop
    ? Math.max(input.hardStopPrice,trailingStop)
    : input.hardStopPrice ?? trailingStop;
  const ageMs = input.nowMs - entryMs;
  const targetReached = input.target2 && input.currentPrice >= input.target2 ? "target2"
    : input.target1 && input.currentPrice >= input.target1 ? "target1" : "none";
  const reasons: string[] = [
    `بازده خالص تخمینی پس از هزینه‌ها: ${netPnlPct.toFixed(2)}٪`,
    `سود/زیان خالص تخمینی: ${Math.round(netPnlToman).toLocaleString("en-US")} تومان`,
  ];
  let status: PositionReview["status"] = "hold";
  if (stopPrice !== null && input.currentPrice <= stopPrice) {
    status = "exit"; reasons.push("قیمت به حد ضرر یا حد ضرر متحرک رسیده است.");
  } else if (targetReached === "target2") {
    status = "exit"; reasons.push("هدف دوم قیمت لمس شده است؛ بررسی خروج کامل.");
  } else if (targetReached === "target1") {
    status = "trim"; reasons.push("هدف اول لمس شده است؛ بررسی ذخیره بخشی از سود و انتقال حد ضرر.");
  } else if (input.marketRegime.regime === "bearish" || input.marketRegime.regime === "high_volatility") {
    status = "trim"; reasons.push("رژیم بازار نامساعد است؛ کاهش ریسک موقعیت را بررسی کنید.");
  } else if (ageMs > HORIZON_MS[input.horizon]) {
    status = "trim"; reasons.push("افق زمانی برنامه‌ریزی‌شده سپری شده؛ فرضیه معامله را دوباره ارزیابی کنید.");
  } else {
    reasons.push("حد ضرر و اهداف هنوز فعال نشده‌اند؛ نگهداری فقط تا زمانی که فرضیه و داده معتبر بماند.");
  }
  return {
    status,symbol:input.symbol,netPnlPct,netPnlToman,stopPrice,trailingStop,targetReached,
    reasons,missingEvidence:[],manualActionOnly:true,
  };
}
