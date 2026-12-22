import { calculateSymbolChange, filterMarketSymbols } from "./symbol-detail";
import type { MarketWatchNormalizedRow } from "./marketwatch";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const base: MarketWatchNormalizedRow = {
  symbol: "فملی", normalizedSymbol: "فملی", isin: null, instrumentCode: null, companyIsin: null,
  sourceEventDate: null, sourceEventTime: null, sourceTimestampCandidate: null,
  sourceTimestampStatus: "not_provided", orderBookCandidateKeys: [], description: "ملی صنایع مس ایران",
  last: 105, close: 104, first: 100, yesterday: 100, low: 99, high: 106,
  tradeCount: 10, volume: 1000, turnover: 100000, lastSource: "pdv", closeSource: "pcl",
  hasCurrentPrice: true, hasAnyPrice: true, hasPositiveActivity: true, activityStatus: "positive",
};
assert(calculateSymbolChange(base) === 5, "Change should use last price against yesterday");
assert(calculateSymbolChange({ ...base, last: null, close: 103 }) === 3, "Close should be fallback when last is missing");
assert(calculateSymbolChange({ ...base, yesterday: 0 }) === null, "Zero reference price must not produce a percentage");
assert(calculateSymbolChange({ ...base, last: null, close: null }) === null, "Missing current price must return null");
assert(filterMarketSymbols([base], "فملی").length === 1, "Persian symbol search should work");
assert(filterMarketSymbols([base], "صنایع مس").length === 1, "Description search should work");
assert(filterMarketSymbols([{ ...base, hasAnyPrice: false }], "").length === 0, "Rows without usable prices should be hidden");
console.log("Symbol detail tests passed");
