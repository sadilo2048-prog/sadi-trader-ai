export type MarketWatchNormalizedRow = {
  symbol: string;
  normalizedSymbol: string;
  /** Instrument ISIN, not the issuer/company cIsin. */
  isin: string | null;
  instrumentCode: string | null;
  companyIsin: string | null;
  sourceEventDate: string | null;
  sourceEventTime: string | null;
  sourceTimestampCandidate: string | null;
  sourceTimestampStatus: "candidate_unverified" | "not_provided" | "invalid";
  orderBookCandidateKeys: string[];
  description: string;
  last: number | null;
  close: number | null;
  first: number | null;
  yesterday: number | null;
  low: number | null;
  high: number | null;
  tradeCount: number | null;
  volume: number | null;
  turnover: number | null;
  lastSource: string;
  closeSource: string;
  hasCurrentPrice: boolean;
  hasAnyPrice: boolean;
  hasPositiveActivity: boolean;
  activityStatus: "positive" | "zero" | "unknown";
};

function numericValue(input: unknown): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (typeof input === "object" && !Array.isArray(input)) {
    return numericValue((input as Record<string, unknown>).value);
  }
  if (typeof input !== "string") return null;
  const normalized = input
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[٬,\s]/g, "")
    .replace(/٫/g, ".");
  if (!normalized || normalized === "-" || normalized === "—") return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function numericField(
  item: Record<string, unknown>,
  compact: string,
  fallback?: string,
): number | null {
  const primary = numericValue(item[compact]);
  if (primary !== null) return primary;
  return fallback ? numericValue(item[fallback]) : null;
}

function positiveField(
  item: Record<string, unknown>,
  compact: string,
  fallback?: string,
): { value: number | null; source: string } {
  const primary = numericValue(item[compact]);
  if (primary !== null && primary > 0) return { value: primary, source: compact };
  if (fallback) {
    const secondary = numericValue(item[fallback]);
    if (secondary !== null && secondary > 0) return { value: secondary, source: fallback };
  }
  return { value: null, source: "unavailable" };
}

export function normalizeTickerSymbol(input: unknown): string {
  return String(input ?? "")
    .normalize("NFKC")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[\s\u200c\u200d._-]+/g, "")
    .toLowerCase();
}


function parseTsetmcEventTime(dateInput: unknown, timeInput: unknown): {
  date: string | null;
  time: string | null;
  timestamp: string | null;
  status: "candidate_unverified" | "not_provided" | "invalid";
} {
  const rawDate = String(dateInput ?? "").replace(/\D/g, "");
  const rawTime = String(timeInput ?? "").replace(/\D/g, "").padStart(6, "0");
  const dateIsSentinel = !rawDate || /^0+$/.test(rawDate);
  const hasTime = String(timeInput ?? "").trim().length > 0;
  const validClock = /^\d{6}$/.test(rawTime) &&
    Number(rawTime.slice(0, 2)) <= 23 &&
    Number(rawTime.slice(2, 4)) <= 59 &&
    Number(rawTime.slice(4, 6)) <= 59;
  if (dateIsSentinel && !hasTime) return { date: null, time: null, timestamp: null, status: "not_provided" };
  if (dateIsSentinel && hasTime && validClock) {
    return {
      date: null,
      time: `${rawTime.slice(0, 2)}:${rawTime.slice(2, 4)}:${rawTime.slice(4, 6)}`,
      timestamp: null,
      status: "not_provided",
    };
  }
  if (!hasTime) {
    return { date: /^\d{8}$/.test(rawDate) ? rawDate : null, time: null, timestamp: null, status: "not_provided" };
  }
  if (!validClock) {
    return { date: /^\d{8}$/.test(rawDate) ? rawDate : null, time: null, timestamp: null, status: "invalid" };
  }
  const year = Number(rawDate.slice(0, 4));
  const month = Number(rawDate.slice(4, 6));
  const day = Number(rawDate.slice(6, 8));
  const hour = Number(rawTime.slice(0, 2));
  const minute = Number(rawTime.slice(2, 4));
  const second = Number(rawTime.slice(4, 6));
  const date = new Date(Date.UTC(year, month - 1, day));
  const validDate = /^\d{8}$/.test(rawDate) && month >= 1 && month <= 12 && day >= 1 &&
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  const validTime = /^\d{6}$/.test(rawTime) && hour <= 23 && minute <= 59 && second <= 59;
  if (!validDate || !validTime) {
    return { date: /^\d{8}$/.test(rawDate) ? rawDate : null, time: /^\d{6}$/.test(rawTime) ? rawTime : null, timestamp: null, status: "invalid" };
  }
  const normalizedDate = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
  const normalizedTime = `${rawTime.slice(0, 2)}:${rawTime.slice(2, 4)}:${rawTime.slice(4, 6)}`;
  return {
    date: normalizedDate,
    time: normalizedTime,
    timestamp: `${normalizedDate}T${normalizedTime}+03:30`,
    status: "candidate_unverified",
  };
}

function candidateOrderBookKeys(item: Record<string, unknown>): string[] {
  return Object.keys(item).filter((key) => /(best.?limit|bid|ask|buy|sell|order|dem|meof)/i.test(key)).sort();
}

export function normalizeMarketWatchRows(rows: unknown[]): MarketWatchNormalizedRow[] {
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return [];
    const item = row as Record<string, unknown>;
    const symbol = String(item.lva ?? item.lVal18AFC ?? item.instrumentName ?? item.symbol ?? "").trim();
    const description = String(item.lvc ?? item.lVal30 ?? item.companyNamePersian ?? "").trim();
    const lastField = positiveField(item, "pdv", "pDrCotVal");
    const closeField = positiveField(item, "pcl", "pClosing");
    const first = positiveField(item, "pf");
    const yesterday = positiveField(item, "py");
    const low = positiveField(item, "pmn");
    const high = positiveField(item, "pmx");
    const tradeCount = numericField(item, "ztt", "zTotTran");
    const volume = numericField(item, "qtj", "qTotTran5J");
    const turnover = numericField(item, "qtc", "qTotCap");
    const eventTime = parseTsetmcEventTime(item.dEven, item.hEven);
    const activityValues = [tradeCount, volume, turnover].filter((value): value is number => value !== null);
    const hasPositiveActivity = activityValues.some((value) => value > 0);
    const activityStatus = hasPositiveActivity
      ? "positive"
      : activityValues.length > 0 && activityValues.every((value) => value === 0)
        ? "zero"
        : "unknown";
    const last = lastField.value;
    const close = closeField.value;
    const firstValue = first.value;
    const yesterdayValue = yesterday.value;
    const lowValue = low.value;
    const highValue = high.value;
    const hasCurrentPrice = last !== null || close !== null;
    const hasAnyPrice = [last, close, firstValue, yesterdayValue, lowValue, highValue].some((value) => value !== null);
    return [{
      symbol,
      normalizedSymbol: normalizeTickerSymbol(symbol),
      isin: String(item.insID ?? item.instrumentID ?? item.instrumentId ?? item.isin ?? "").trim() || null,
      instrumentCode: String(item.insCode ?? item.inscode ?? "").trim() || null,
      companyIsin: String(item.cIsin ?? "").trim() || null,
      sourceEventDate: eventTime.date,
      sourceEventTime: eventTime.time,
      sourceTimestampCandidate: eventTime.timestamp,
      sourceTimestampStatus: eventTime.status,
      orderBookCandidateKeys: candidateOrderBookKeys(item),
      description,
      last,
      close,
      first: firstValue,
      yesterday: yesterdayValue,
      low: lowValue,
      high: highValue,
      tradeCount,
      volume,
      turnover,
      lastSource: lastField.source,
      closeSource: closeField.source,
      hasCurrentPrice,
      hasAnyPrice,
      hasPositiveActivity,
      activityStatus,
    }];
  });
}

export function matchMarketSymbols(tseSymbols: string[], marketWatchSymbols: string[]) {
  const tse = new Set(tseSymbols.map(normalizeTickerSymbol).filter(Boolean));
  const marketWatch = new Set(marketWatchSymbols.map(normalizeTickerSymbol).filter(Boolean));
  const matched = [...marketWatch].filter((symbol) => tse.has(symbol));
  const unmatchedTse = [...tse].filter((symbol) => !marketWatch.has(symbol));
  const unmatchedMarketWatch = [...marketWatch].filter((symbol) => !tse.has(symbol));
  const pct = marketWatch.size > 0 ? Math.round((matched.length / marketWatch.size) * 100) : 0;
  return {
    matchedCount: matched.length,
    tseCount: tse.size,
    marketWatchCount: marketWatch.size,
    notes: [
      `تطبیق نمادها پس از یکسان‌سازی حروف فارسی/عربی، ارقام و فاصله: ${matched.length} تطبیق دقیق از ${marketWatch.size} نماد یکتای MarketWatch (${pct}٪).`,
      `نمادهای یکتای TSE: ${tse.size}؛ بدون تطبیق در MarketWatch: ${unmatchedTse.length}؛ بدون تطبیق در TSE: ${unmatchedMarketWatch.length}.`,
      `نمونه تطبیق دقیق: ${matched.slice(0, 8).join("، ") || "ندارد"}.`,
      `نمونه بدون تطبیق MarketWatch: ${unmatchedMarketWatch.slice(0, 8).join("، ") || "ندارد"}.`,
      "تطبیق فقط بر اساس برابری دقیق نماد نرمال‌شده است؛ هیچ تطبیق فازی یا حدسی انجام نمی‌شود و نتیجه به‌تنهایی اثبات یکسان‌بودن شناسه ابزار نیست.",
    ],
  };
}
