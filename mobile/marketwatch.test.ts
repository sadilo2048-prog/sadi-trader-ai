import { matchMarketSymbols, normalizeMarketWatchRows, normalizeTickerSymbol } from "./marketwatch";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const rows = normalizeMarketWatchRows([
  {
    lva: "ضهرم۱۰۳۳",
    pdv: 84200,
    pcl: 86373,
    pf: 99100,
    py: 92148,
    ztt: 155,
    qtj: 635,
    qtc: 54846924000,
    pDrCotVal: 0,
    pClosing: 0,
  },
  {
    lva: "شناسه‌دار",
    insCode: "123456789",
    insID: "IRO1TEST0001",
    cIsin: "IRO1COMPANY0001",
    dEven: "20261223",
    hEven: "09:31:05",
    bestLimits: [{ buy: 1, sell: 2 }],
    pMeDem: 123,
  },
  {
    lva: "cIsin-فقط",
    cIsin: "IRO1COMPANY0002",
  },
  {
    lva: "زمان-نامعتبر",
    dEven: "20261345",
    hEven: "29:99:99",
  },
  {
    lva: "زمان-ناقص",
    dEven: "20261223",
  },
  {
    lva: "فقط-ساعت",
    dEven: 0,
    hEven: "09:31:05",
  },
  {
    lva: "نماد۲",
    pdv: 0,
    pDrCotVal: 12345,
    pcl: 0,
    pClosing: 12000,
    ztt: 0,
    qtj: 0,
    qtc: 0,
    py: 11000,
  },
  { lva: "بدون‌فعالیت", py: 1000, ztt: 0, qtj: 0, qtc: 0 },
]);

assert(rows[0].last === 84200 && rows[0].lastSource === "pdv", "compact last price must take precedence");
assert(rows[0].isin === null, "Instrument ISIN should remain null when the source does not provide it");
assert(rows[1].isin === "IRO1TEST0001", "Instrument ISIN must come from insID, not issuer cIsin");
assert(rows[1].companyIsin === "IRO1COMPANY0001", "Issuer cIsin must be preserved separately");
assert(rows[1].instrumentCode === "123456789", "TSETMC insCode must be preserved separately");
assert(rows[1].sourceTimestampCandidate === "2026-12-23T09:31:05+03:30", "valid event date/time should be retained as an unverified candidate");
assert(rows[1].sourceTimestampStatus === "candidate_unverified", "event time must not be promoted to verified freshness");
assert(rows[1].orderBookCandidateKeys.includes("bestLimits") && rows[1].orderBookCandidateKeys.includes("pMeDem"), "possible order-book keys should be inventoried without assuming their schema");
assert(rows[2].isin === null && rows[2].companyIsin === "IRO1COMPANY0002", "issuer cIsin alone must never be treated as instrument ISIN");
assert(rows[3].sourceTimestampCandidate === null && rows[3].sourceTimestampStatus === "invalid", "invalid event date/time must be rejected");
assert(rows[4].sourceTimestampCandidate === null && rows[4].sourceTimestampStatus === "not_provided", "date without event time must not be treated as midnight");
assert(rows[5].sourceTimestampCandidate === null && rows[5].sourceTimestampStatus === "not_provided" && rows[5].sourceEventDate === null && rows[5].sourceEventTime === "09:31:05", "zero source date with a valid clock must be preserved as time-only, never as a complete timestamp");
assert(rows[0].close === 86373 && rows[0].closeSource === "pcl", "compact close must take precedence");
assert(rows[0].tradeCount === 155 && rows[0].volume === 635 && rows[0].turnover === 54846924000, "activity fields must map");
assert(rows[0].hasPositiveActivity && rows[0].activityStatus === "positive", "positive activity must be distinct");
const legacyRow = rows.find((row) => row.symbol === "نماد۲");
const referenceOnlyRow = rows.find((row) => row.symbol === "بدون‌فعالیت");
assert(legacyRow !== undefined && legacyRow.last === 12345 && legacyRow.lastSource === "pDrCotVal", "legacy last price must be fallback");
assert(legacyRow.close === 12000 && legacyRow.closeSource === "pClosing", "legacy close must be fallback");
assert(!legacyRow.hasPositiveActivity && legacyRow.activityStatus === "zero", "zero activity must not count as traded");
assert(referenceOnlyRow !== undefined && referenceOnlyRow.hasAnyPrice && !referenceOnlyRow.hasCurrentPrice, "reference price must not become a current quote");
assert(!referenceOnlyRow.hasPositiveActivity, "reference price alone must not imply trading");
assert(normalizeTickerSymbol("كالا ۱۲") === normalizeTickerSymbol("کالا12"), "Arabic/Persian letters, digits and spaces must normalize");
const matched = matchMarketSymbols(["آ س پ", "فملی"], ["آس‌پ", "فملی", "نماد دیگر"]);
assert(matched.matchedCount === 2, "normalized exact ticker matching must work");
assert(matched.marketWatchCount === 3 && matched.tseCount === 2, "unique symbol counts must be reported");
console.log("MarketWatch normalization tests passed");
