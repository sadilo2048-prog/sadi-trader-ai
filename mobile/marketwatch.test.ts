import { matchMarketSymbols, normalizeMarketWatchRows, normalizeTickerSymbol } from "./marketwatch";

function assert(condition: boolean, message: string): void {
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
assert(rows[0].isin === null, "ISIN should remain null when the source does not provide it");
assert(rows[0].close === 86373 && rows[0].closeSource === "pcl", "compact close must take precedence");
assert(rows[0].tradeCount === 155 && rows[0].volume === 635 && rows[0].turnover === 54846924000, "activity fields must map");
assert(rows[0].hasPositiveActivity && rows[0].activityStatus === "positive", "positive activity must be distinct");
assert(rows[1].last === 12345 && rows[1].lastSource === "pDrCotVal", "legacy last price must be fallback");
assert(rows[1].close === 12000 && rows[1].closeSource === "pClosing", "legacy close must be fallback");
assert(!rows[1].hasPositiveActivity && rows[1].activityStatus === "zero", "zero activity must not count as traded");
assert(rows[2].hasAnyPrice && !rows[2].hasCurrentPrice, "reference price must not become a current quote");
assert(!rows[2].hasPositiveActivity, "reference price alone must not imply trading");
assert(normalizeTickerSymbol("كالا ۱۲") === normalizeTickerSymbol("کالا12"), "Arabic/Persian letters, digits and spaces must normalize");
const matched = matchMarketSymbols(["آ س پ", "فملی"], ["آس‌پ", "فملی", "نماد دیگر"]);
assert(matched.matchedCount === 2, "normalized exact ticker matching must work");
assert(matched.marketWatchCount === 3 && matched.tseCount === 2, "unique symbol counts must be reported");
console.log("MarketWatch normalization tests passed");
