import type { TsetmcEvidence } from "./tsetmc-client";

export type OrderFlowAnalysis = {
  status: "assessable" | "partial" | "blocked";
  source: "TSETMC public CDN";
  receivedAt: string;
  receivedAgeMs: number | null;
  sourceFreshness: "unknown";
  bestBid: number | null;
  bestAsk: number | null;
  spreadPct: number | null;
  bidDepth: number | null;
  askDepth: number | null;
  depthImbalancePct: number | null;
  validBookLevels: number;
  individualNetVolume: number | null;
  nonIndividualNetVolume: number | null;
  individualNetValueEstimate: number | null;
  individualFlow: "net_buy" | "net_sell" | "balanced" | "unknown";
  nonIndividualFlow: "net_buy" | "net_sell" | "balanced" | "unknown";
  flowDivergence: boolean | null;
  individualAverageBuySize: number | null;
  individualAverageSellSize: number | null;
  nonIndividualAverageBuySize: number | null;
  nonIndividualAverageSellSize: number | null;
  interpretation: string[];
  warnings: string[];
  tradeSignalAllowed: false;
};

function validNonNegative(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value >= 0 ? value : null;
}
function validPositive(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value > 0 ? value : null;
}
function direction(net: number | null): OrderFlowAnalysis["individualFlow"] {
  if (net === null || !Number.isFinite(net)) return "unknown";
  return net > 0 ? "net_buy" : net < 0 ? "net_sell" : "balanced";
}
function averageSize(volume: number | null, count: number | null): number | null {
  const v = validNonNegative(volume);
  const c = validPositive(count);
  return v !== null && c !== null ? v / c : null;
}

/** Summarizes the raw book and investor-type volumes without manufacturing a trade signal. */
export function analyzeTsetmcOrderFlow(
  evidence: TsetmcEvidence,
  nowMs = Date.now(),
): OrderFlowAnalysis {
  const quote = evidence.quote;
  const book = evidence.orderBook;
  const flow = evidence.clientType;
  const identityBlocked = quote.identityStatus === "mismatch" || quote.status === "identity_mismatch";
  const received = Date.parse(evidence.receivedAt);
  const receivedAgeMs = Number.isFinite(received) ? Math.max(0, nowMs - received) : null;

  const levels = book.levels.filter((level) =>
    validPositive(level.buyPrice) !== null || validPositive(level.sellPrice) !== null
  );
  const bidDepthFromLevels = levels.reduce((sum, level) => sum + (validNonNegative(level.buyVolume) ?? 0), 0);
  const askDepthFromLevels = levels.reduce((sum, level) => sum + (validNonNegative(level.sellVolume) ?? 0), 0);
  const bidDepth = validNonNegative(book.bidDepth) ?? (levels.length ? bidDepthFromLevels : null);
  const askDepth = validNonNegative(book.askDepth) ?? (levels.length ? askDepthFromLevels : null);
  const totalDepth = bidDepth !== null && askDepth !== null ? bidDepth + askDepth : null;
  const depthImbalancePct = totalDepth !== null && totalDepth > 0
    ? ((bidDepth! - askDepth!) / totalDepth) * 100
    : null;

  const bestBid = validPositive(book.bestBid);
  const bestAsk = validPositive(book.bestAsk);
  const crossedBook = bestBid !== null && bestAsk !== null && bestAsk < bestBid;
  const midpoint = bestBid !== null && bestAsk !== null && !crossedBook ? (bestBid + bestAsk) / 2 : null;
  const spreadPct = midpoint !== null && midpoint > 0 ? ((bestAsk! - bestBid!) / midpoint) * 100 : null;

  const individualNetVolume = validNonNegative(flow.individualBuyVolume) !== null &&
    validNonNegative(flow.individualSellVolume) !== null
    ? flow.individualBuyVolume! - flow.individualSellVolume! : null;
  const nonIndividualNetVolume = validNonNegative(flow.nonIndividualBuyVolume) !== null &&
    validNonNegative(flow.nonIndividualSellVolume) !== null
    ? flow.nonIndividualBuyVolume! - flow.nonIndividualSellVolume! : null;
  const lastPrice = validPositive(quote.last) ?? validPositive(quote.close);
  const individualNetValueEstimate = individualNetVolume !== null && lastPrice !== null
    ? individualNetVolume * lastPrice : null;
  const individualFlow = direction(individualNetVolume);
  const nonIndividualFlow = direction(nonIndividualNetVolume);
  const flowDivergence = individualFlow !== "unknown" && nonIndividualFlow !== "unknown" &&
    individualFlow !== "balanced" && nonIndividualFlow !== "balanced" && individualFlow !== nonIndividualFlow
    ? true : individualFlow === "unknown" || nonIndividualFlow === "unknown" ? null : false;

  const warnings: string[] = [];
  if (identityBlocked) warnings.push("شناسه ابزار با پاسخ قیمت تطبیق ندارد؛ تحلیل مسدود است.");
  if (quote.sourceTimestampStatus !== "candidate_unverified") warnings.push("زمان منبع قیمت معتبر/قابل‌تأیید در دسترس نیست.");
  else warnings.push("زمان منبع فقط نامزد تأییدنشده است؛ زمان دریافت گوشی جایگزین آن نیست.");
  if (flow.freshness !== "unknown" || flow.sourceTimestamp !== null) {
    warnings.push("قرارداد تازگی داده جریان حقیقی/غیرحقیقی باید جداگانه اعتبارسنجی شود.");
  } else {
    warnings.push("جریان حقیقی/غیرحقیقی timestamp مستقل ندارد؛ تازگی آن نامشخص است.");
  }
  if (book.status !== "reachable" || spreadPct === null || depthImbalancePct === null) {
    warnings.push("دفتر سفارش ناقص است یا فاصله/عمق دو سمت قابل محاسبه نیست.");
  }
  if (individualNetVolume === null || nonIndividualNetVolume === null) {
    warnings.push("داده خرید و فروش هر دو گروه برای محاسبه جریان خالص کامل نیست.");
  }
  if (crossedBook) warnings.push("بهترین فروش پایین‌تر از بهترین خرید است؛ دفتر سفارش ناسازگار تلقی شد.");
  if (receivedAgeMs === null) warnings.push("زمان دریافت پاسخ قابل‌خواندن نیست.");
  else if (receivedAgeMs > 60_000) warnings.push("snapshot دریافت‌شده بیش از ۶۰ ثانیه عمر دارد؛ برای وضعیت جاری دوباره دریافت شود.");

  const interpretation: string[] = [];
  interpretation.push(
    individualFlow === "net_buy" ? "حقیقی‌ها خالص خریدار حجمی هستند." :
    individualFlow === "net_sell" ? "حقیقی‌ها خالص فروشنده حجمی هستند." :
    individualFlow === "balanced" ? "خالص حجم حقیقی تقریباً صفر است." :
    "جریان خالص حقیقی قابل محاسبه نیست."
  );
  interpretation.push(
    nonIndividualFlow === "net_buy" ? "غیرحقیقی‌ها خالص خریدار حجمی هستند." :
    nonIndividualFlow === "net_sell" ? "غیرحقیقی‌ها خالص فروشنده حجمی هستند." :
    nonIndividualFlow === "balanced" ? "خالص حجم غیرحقیقی تقریباً صفر است." :
    "جریان خالص غیرحقیقی قابل محاسبه نیست."
  );
  if (flowDivergence === true) interpretation.push("جهت خالص حجم حقیقی و غیرحقیقی مخالف است؛ این اختلاف به‌تنهایی نشانه ورود پول هوشمند نیست.");
  if (depthImbalancePct !== null) interpretation.push(
    depthImbalancePct > 10 ? "عمق سفارش‌های خرید از فروش بیشتر است." :
    depthImbalancePct < -10 ? "عمق سفارش‌های فروش از خرید بیشتر است." :
    "عمق دو سمت دفتر سفارش نسبتاً متعادل است."
  );
  if (individualNetValueEstimate !== null) interpretation.push("ارزش خالص حقیقی فقط برآورد تقریبیِ خالص حجم ضربدر آخرین/پایانی است؛ جریان نقدی واقعی یا ارزش معاملات تفکیک‌شده نیست.");

  const status = identityBlocked ? "blocked" :
    spreadPct !== null && depthImbalancePct !== null && individualNetVolume !== null && nonIndividualNetVolume !== null
      ? "assessable" : "partial";

  return {
    status, source: "TSETMC public CDN", receivedAt: evidence.receivedAt, receivedAgeMs,
    sourceFreshness: "unknown", bestBid, bestAsk, spreadPct, bidDepth, askDepth,
    depthImbalancePct, validBookLevels: levels.length, individualNetVolume, nonIndividualNetVolume,
    individualNetValueEstimate, individualFlow, nonIndividualFlow, flowDivergence,
    individualAverageBuySize: averageSize(flow.individualBuyVolume, flow.individualBuyCount),
    individualAverageSellSize: averageSize(flow.individualSellVolume, flow.individualSellCount),
    nonIndividualAverageBuySize: averageSize(flow.nonIndividualBuyVolume, flow.nonIndividualBuyCount),
    nonIndividualAverageSellSize: averageSize(flow.nonIndividualSellVolume, flow.nonIndividualSellCount),
    interpretation, warnings, tradeSignalAllowed: false,
  };
}
