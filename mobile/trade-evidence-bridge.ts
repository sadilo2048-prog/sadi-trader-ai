import type { TsetmcEvidence } from "./tsetmc-client";

export type EvidenceDomainState = "verified" | "present_unverified" | "missing" | "invalid" | "conflicting";
export type TradeEvidenceDomain = {
  state: EvidenceDomainState;
  detail: string;
  value: number | null;
};
export type TsetmcTradeEvidenceAssessment = {
  symbol: string;
  insCode: string;
  receivedAt: string;
  identity: "matched" | "mismatch" | "unverified";
  domains: {
    quoteFreshness: TradeEvidenceDomain;
    intradayCandles: TradeEvidenceDomain;
    orderBook: TradeEvidenceDomain;
    spread: TradeEvidenceDomain;
    moneyFlow: TradeEvidenceDomain;
  };
  verifiedCoverage: { available: number; required: 5 };
  presentUnverified: number;
  missing: number;
  invalid: number;
  conflicting: number;
  tradeDecision: "WAIT";
  tradeDecisionAllowed: false;
  blockers: string[];
};

/**
 * Converts the existing TSETMC instrument response into explicit trade-evidence
 * states. It deliberately does not upgrade device receive time or dEven/hEven
 * candidates into source timestamps. TSETMC's daily history is not intraday data.
 */
export function assessTsetmcTradeEvidence(
  evidence: TsetmcEvidence,
  expectedInsCode: string,
): TsetmcTradeEvidenceAssessment {
  const sameInstrument = evidence.insCode === expectedInsCode &&
    evidence.quote.requestedInsCode === expectedInsCode;
  const identityMatched = sameInstrument &&
    evidence.quote.identityStatus === "matched" &&
    evidence.quote.returnedInsCode === expectedInsCode;
  const identity: TsetmcTradeEvidenceAssessment["identity"] = !sameInstrument ||
    evidence.quote.identityStatus === "mismatch"
    ? "mismatch"
    : identityMatched ? "matched" : "unverified";

  const quotePrice = evidence.quote.last ?? evidence.quote.close;
  const quoteFreshness: TradeEvidenceDomain = identity === "mismatch"
    ? { state: "conflicting", detail: "شناسه ابزار یا InsCode با نماد هدف تعارض دارد.", value: null }
    : identity !== "matched"
      ? { state: "present_unverified", detail: "قیمت دریافت شده اما هویت ابزار با InsCode برگشتی تأیید نشده است.", value: quotePrice }
      : evidence.quote.status !== "reachable" || quotePrice === null || !Number.isFinite(quotePrice) || quotePrice <= 0
        ? { state: "missing", detail: "قیمت معتبر و مثبت برای ابزار موجود نیست.", value: null }
        : evidence.quote.sourceTimestampStatus === "invalid"
          ? { state: "invalid", detail: "timestamp نامزد منبع نامعتبر است.", value: quotePrice }
          : { state: "present_unverified", detail: evidence.quote.sourceTimestampCandidate
              ? "قیمت و هویت موجود است، اما dEven/hEven فقط timestamp نامزد تأییدنشده است."
              : "قیمت موجود است، اما timestamp اختصاصی منبع وجود ندارد.", value: quotePrice };

  const intradayCandles: TradeEvidenceDomain = {
    state: "missing",
    detail: evidence.history.candles.length
      ? "تاریخچه موجود روزانه است و به‌جای کندل‌های معتبر ۱، ۵ و ۱۵ دقیقه‌ای استفاده نمی‌شود."
      : "کندل درون‌روزی معتبر در دسترس نیست.",
    value: evidence.history.candles.length,
  };

  const book = evidence.orderBook;
  const validBook = book.status === "reachable" &&
    book.bestBid !== null && book.bestAsk !== null &&
    Number.isFinite(book.bestBid) && Number.isFinite(book.bestAsk) &&
    book.bestBid > 0 && book.bestAsk >= book.bestBid &&
    book.bidDepth !== null && book.askDepth !== null &&
    Number.isFinite(book.bidDepth) && Number.isFinite(book.askDepth) &&
    book.bidDepth >= 0 && book.askDepth >= 0;
  const orderBook: TradeEvidenceDomain = identity === "mismatch"
    ? { state: "conflicting", detail: "دفتر سفارش به ابزار دارای شناسه متعارض منتسب است.", value: null }
    : !validBook
      ? { state: book.status === "schema_unrecognized" ? "invalid" : "missing", detail: "دفتر سفارش دوطرفه با قیمت و عمق معتبر موجود نیست.", value: null }
      : { state: "present_unverified", detail: "دفتر سفارش دریافت شده، اما endpoint زمان منبع اختصاصی را ارائه نمی‌کند؛ زمان دریافت گوشی کافی نیست.", value: book.bidDepth! + book.askDepth! };

  const spreadPct = validBook
    ? ((book.bestAsk! - book.bestBid!) / ((book.bestAsk! + book.bestBid!) / 2)) * 100
    : null;
  const spread: TradeEvidenceDomain = spreadPct === null
    ? { state: "missing", detail: "فاصله خرید و فروش از دفتر سفارش معتبر قابل محاسبه نیست.", value: null }
    : { state: "present_unverified", detail: "فاصله قیمت محاسبه شد، اما تازگی دفتر سفارش تأیید نشده است.", value: spreadPct };

  const flow = evidence.clientType;
  const flowValuesPresent = flow.status === "reachable" &&
    flow.individualBuyVolume !== null && flow.individualSellVolume !== null &&
    Number.isFinite(flow.individualBuyVolume) && Number.isFinite(flow.individualSellVolume) &&
    flow.individualBuyVolume >= 0 && flow.individualSellVolume >= 0;
  const moneyFlow: TradeEvidenceDomain = !flowValuesPresent
    ? { state: flow.status === "schema_unrecognized" ? "invalid" : "missing", detail: "حجم خرید و فروش حقیقی قابل استخراج و اعتبارسنجی نیست.", value: null }
    : { state: "present_unverified", detail: "حجم خرید و فروش حقیقی موجود است، اما timestamp منبع ندارد و جریان پول ریالی محسوب نمی‌شود.", value: flow.individualBuyVolume! - flow.individualSellVolume! };

  const domains = { quoteFreshness, intradayCandles, orderBook, spread, moneyFlow };
  const values = Object.values(domains);
  const verifiedCoverage = values.filter((item) => item.state === "verified").length;
  const presentUnverified = values.filter((item) => item.state === "present_unverified").length;
  const missing = values.filter((item) => item.state === "missing").length;
  const invalid = values.filter((item) => item.state === "invalid").length;
  const conflicting = values.filter((item) => item.state === "conflicting").length;
  const blockers = values.filter((item) => item.state !== "verified").map((item) => item.detail);
  if (identity !== "matched") blockers.unshift("هویت یکتای ابزار تأیید نشده است.");
  blockers.push("منبع مستقل دوم قیمت و timestamp معتبر هم‌زمان در این اتصال فراهم نشده است.");
  return {
    symbol: evidence.quote.symbol ?? "نماد نامشخص",
    insCode: evidence.insCode,
    receivedAt: evidence.receivedAt,
    identity,
    domains,
    verifiedCoverage: { available: verifiedCoverage, required: 5 },
    presentUnverified,
    missing,
    invalid,
    conflicting,
    tradeDecision: "WAIT",
    tradeDecisionAllowed: false,
    blockers: [...new Set(blockers)],
  };
}

export function formatTsetmcTradeEvidenceAssessment(
  assessment: TsetmcTradeEvidenceAssessment,
): string {
  const lines = [
    `${assessment.symbol} | تصمیم فعلی: انتظار (WAIT)`,
    `پوشش تأییدشده: ${assessment.verifiedCoverage.available}/${assessment.verifiedCoverage.required} · موجود اما تأییدنشده: ${assessment.presentUnverified} · مفقود: ${assessment.missing} · نامعتبر: ${assessment.invalid} · متعارض: ${assessment.conflicting}`,
    `هویت ابزار: ${assessment.identity}`,
  ];
  for (const [label, item] of Object.entries(assessment.domains)) {
    lines.push(`${label}: ${item.state} — ${item.detail}`);
  }
  assessment.blockers.forEach((item) => lines.push(`مانع تصمیم: ${item}`));
  lines.push("هیچ سفارشی ثبت، ویرایش یا لغو نشده است.");
  return lines.join("\n");
}
